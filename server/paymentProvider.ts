import crypto from 'node:crypto';
import PDFDocument from 'pdfkit';
import type { Database } from 'sql.js';
import { getConfigValue, persistDb, queryOne, runSql, setConfigValue } from './db.ts';
import { decryptString, encryptString } from './security.ts';

export type PaymentMethodId = 'mpesa' | 'illicocash' | 'airtel' | 'rawbank';

export interface CheckoutPaymentInstruction {
  method: PaymentMethodId;
  label: string;
  accountValue: string;
  holderName: string;
  currencyNote: string;
  configured: boolean;
  steps: string[];
}

export interface PaymentProvider {
  readonly id: string;
  readonly name: string;
  readonly isAutomatic: boolean;
  getInstructions(db: Database, method: PaymentMethodId): CheckoutPaymentInstruction;
}

const METHOD_META: Record<
  PaymentMethodId,
  {
    label: string;
    envAccountKey: string;
    envHolderKey: string;
    steps: string[];
  }
> = {
  mpesa: {
    label: 'M-Pesa (Vodacom RDC)',
    envAccountKey: 'PAY_MPESA_NUMBER',
    envHolderKey: 'PAY_MPESA_HOLDER_NAME',
    steps: [
      "Ouvrez votre application M-Pesa ou le menu officiel de l'opérateur sur votre téléphone.",
      'Envoyez le montant exact indiqué vers le numéro de réception ci-dessous.',
      'Indiquez le code de référence de commande dans le motif ou message si votre opérateur le permet.',
      'Conservez précieusement le SMS de confirmation contenant l’identifiant de transaction.',
    ],
  },
  illicocash: {
    label: 'IllicoCash',
    envAccountKey: 'PAY_ILLICOCASH_NUMBER',
    envHolderKey: 'PAY_ILLICOCASH_HOLDER_NAME',
    steps: [
      'Ouvrez votre application officielle IllicoCash ou le menu de paiement mobile.',
      'Effectuez le transfert du montant exact vers le numéro de réception ci-dessous.',
      'Ajoutez le code de référence de la commande dans le motif si disponible.',
      'Conservez le SMS ou reçu de confirmation avec l’identifiant de transaction.',
    ],
  },
  airtel: {
    label: 'Airtel Money',
    envAccountKey: 'PAY_AIRTEL_NUMBER',
    envHolderKey: 'PAY_AIRTEL_HOLDER_NAME',
    steps: [
      'Ouvrez votre application officielle My Airtel / Airtel Money.',
      'Envoyez le montant exact vers le numéro de réception ci-dessous.',
      'Renseignez le code de référence de commande si le champ motif est proposé.',
      'Conservez le SMS de confirmation contenant l’identifiant de transaction.',
    ],
  },
  rawbank: {
    label: 'Virement Bancaire Rawbank',
    envAccountKey: 'PAY_RAWBANK_ACCOUNT',
    envHolderKey: 'PAY_RAWBANK_HOLDER_NAME',
    steps: [
      'Ouvrez votre application bancaire Rawbank (Illico / Rawbank Online) ou rendez-vous au guichet.',
      'Effectuez un virement du montant exact vers le compte ci-dessous.',
      'Indiquez obligatoirement le code de référence de commande en libellé du virement.',
      'Conservez le bordereau ou la référence de confirmation bancaire.',
    ],
  },
};

export const CREDIT_PACKS = [
  { id: 'pack_500', name: 'Pack Découverte', credits: 500, price_usd: 5, validity_months: 12 },
  { id: 'pack_2500', name: 'Pack Studio', credits: 2500, price_usd: 20, validity_months: 12 },
  { id: 'pack_10000', name: 'Pack Production', credits: 10000, price_usd: 65, validity_months: 12 },
];

export class ManualPaymentProvider implements PaymentProvider {
  readonly id = 'manual_verified';
  readonly name = 'Paiement Manuel Vérifié';
  readonly isAutomatic = false;

  getInstructions(db: Database, method: PaymentMethodId): CheckoutPaymentInstruction {
    const meta = METHOD_META[method];
    const row = queryOne<{ account_enc: string; holder_name: string; currency: string }>(
      db,
      'SELECT account_enc, holder_name, currency FROM payment_accounts WHERE method = ?',
      [method]
    );

    const dbAccount = row?.account_enc ? decryptString(row.account_enc) || '' : '';
    const envAccount = process.env[meta.envAccountKey] || '';
    const accountValue = envAccount.trim() || dbAccount.trim();

    const envHolder = process.env[meta.envHolderKey] || '';
    const holderName = envHolder.trim() || row?.holder_name?.trim() || 'Nom du titulaire : à confirmer';

    const currencyNote =
      method === 'rawbank'
        ? process.env.PAY_RAWBANK_CURRENCY || row?.currency || 'USD (à confirmer)'
        : row?.currency || 'USD / CDF';

    return {
      method,
      label: meta.label,
      accountValue: accountValue || 'Compte non configuré côté serveur — contactez l’administrateur',
      holderName,
      currencyNote,
      configured: Boolean(accountValue),
      steps: meta.steps,
    };
  }
}

export const activePaymentProvider: PaymentProvider = new ManualPaymentProvider();

export type AggregatorGatewayId = 'pawapay' | 'flutterwave' | 'cinetpay' | 'stripe';

export interface AggregatorStatus {
  configured: boolean;
  aggregatorName: AggregatorGatewayId;
  webhookSecretConfigured: boolean;
  mode: 'live' | 'sandbox_fallback';
  supportedChannels: string[];
}

export class AggregatorPaymentProvider implements PaymentProvider {
  readonly id = 'aggregator';
  readonly isAutomatic = true;

  get name(): string {
    const gw = this.getGatewayName();
    return `Paiement Automatique (${gw.toUpperCase()})`;
  }

  getGatewayName(): AggregatorGatewayId {
    const raw = (process.env.AGGREGATOR_NAME || 'pawapay').toLowerCase().trim();
    if (raw === 'flutterwave' || raw === 'cinetpay' || raw === 'stripe') return raw;
    return 'pawapay';
  }

  isConfigured(): boolean {
    return Boolean(process.env.AGGREGATOR_API_KEY && process.env.AGGREGATOR_API_KEY.trim().length > 8);
  }

  getWebhookSecret(): string {
    return (process.env.AGGREGATOR_WEBHOOK_SECRET || '').trim();
  }

  getStatus(): AggregatorStatus {
    const configured = this.isConfigured();
    const webhookSecretConfigured = Boolean(this.getWebhookSecret());
    return {
      configured,
      aggregatorName: this.getGatewayName(),
      webhookSecretConfigured,
      mode: configured && webhookSecretConfigured ? 'live' : 'sandbox_fallback',
      supportedChannels: ['Carte Visa / Mastercard', 'Mobile Money Automatique (M-Pesa / Airtel / Orange)'],
    };
  }

  getInstructions(db: Database, method: PaymentMethodId): CheckoutPaymentInstruction {
    return activePaymentProvider.getInstructions(db, method);
  }

  buildCheckoutPayload(params: {
    orderId: string;
    referenceCode: string;
    amountExpected: number;
    currency: string;
    customerEmail: string;
    channel: string;
  }) {
    const status = this.getStatus();
    const appUrl = process.env.APP_URL || 'http://localhost:3000';
    return {
      aggregator: status.aggregatorName,
      liveMode: status.configured,
      channel: params.channel,
      orderId: params.orderId,
      referenceCode: params.referenceCode,
      amountExpected: params.amountExpected,
      currency: params.currency,
      webhookEndpoint: `${appUrl}/api/webhooks/payment-aggregator`,
      notice: status.configured
        ? `Session prête via ${status.aggregatorName.toUpperCase()}. La validation s'effectuera automatiquement dès réception du webhook signé.`
        : "Clé marchand agrégateur (AGGREGATOR_API_KEY) non configurée sur ce serveur : le paiement manuel vérifié reste actif immédiatement, et l'administrateur peut tester le webhook signé en bac à sable.",
    };
  }
}

export const aggregatorPaymentProvider = new AggregatorPaymentProvider();

export function updateReceivingAccount(
  db: Database,
  method: PaymentMethodId,
  accountPlain: string,
  holderName: string,
  currency: string,
  actorId: string
): void {
  const encrypted = accountPlain.trim() ? encryptString(accountPlain.trim()) : '';
  runSql(
    db,
    `UPDATE payment_accounts
     SET account_enc = ?, holder_name = ?, currency = ?, updated_by = ?, updated_at = ?
     WHERE method = ?`,
    [encrypted, holderName.trim(), currency.trim() || 'USD', actorId, new Date().toISOString(), method]
  );
  persistDb();
}

export function generateOrderReference(): string {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let suffix = '';
  const bytes = crypto.randomBytes(5);
  for (let i = 0; i < 5; i++) {
    suffix += chars[bytes[i] % chars.length];
  }
  return `NIO-${suffix}`;
}

export function allocateNextReceiptNumber(db: Database): string {
  const year = new Date().getFullYear();
  const current = Number(getConfigValue(db, 'receipt_sequence', '0')) || 0;
  const next = current + 1;
  setConfigValue(db, 'receipt_sequence', String(next));
  return `NIO-${year}-${String(next).padStart(6, '0')}`;
}

export async function generateReceiptPdfBuffer(params: {
  receiptNumber: string;
  orderReference: string;
  issuedAt: string;
  customerName: string;
  customerEmail: string;
  itemLabel: string;
  amountExpected: number;
  currency: string;
  paymentMethod: string;
  txId: string;
}): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const doc = new PDFDocument({ size: 'A4', margin: 50 });
    const chunks: Buffer[] = [];
    doc.on('data', (c) => chunks.push(c));
    doc.on('end', () => resolve(Buffer.concat(chunks)));
    doc.on('error', reject);

    // Header band
    doc.rect(0, 0, 595.28, 95).fill('#FFF8E7');
    doc.rect(0, 95, 595.28, 4).fill('#F2B705');

    doc.fillColor('#3B2A1A').fontSize(9).font('Helvetica-Bold').text('HIMARA GROUP', 50, 22);
    doc.fillColor('#3B2A1A').fontSize(20).font('Helvetica-Bold').text('NIONSO IA STUDIO', 50, 36);
    doc.fillColor('#B8860B').fontSize(10).font('Helvetica').text('L’Okapi du monde · Tout créer. Tout produire. Tout réunir.', 50, 62);

    doc.fillColor('#1A1A1A').fontSize(16).font('Helvetica-Bold').text(`REÇU OFFICIEL N° ${params.receiptNumber}`, 50, 125);
    doc.fontSize(10).font('Helvetica').fillColor('#555555').text(`Date d'émission : ${new Date(params.issuedAt).toLocaleString('fr-FR')}`, 50, 148);

    // Details box
    doc.roundedRect(50, 175, 495, 220, 8).stroke('#C9A227');

    const rows: [string, string][] = [
      ['Client', `${params.customerName} (${params.customerEmail})`],
      ['Référence commande', params.orderReference],
      ['Prestation / Offre', params.itemLabel],
      ['Montant validé', `${params.amountExpected.toLocaleString('fr-FR')} ${params.currency}`],
      ['Mode de paiement', params.paymentMethod.toUpperCase()],
      ['ID de transaction vérifié', params.txId],
      ['Statut', 'PAYÉ ET VALIDÉ'],
    ];

    let y = 195;
    for (const [label, val] of rows) {
      doc.font('Helvetica-Bold').fillColor('#3B2A1A').fontSize(10).text(label, 70, y, { width: 170 });
      doc.font('Helvetica').fillColor('#1A1A1A').fontSize(10).text(val, 250, y, { width: 275 });
      y += 28;
    }

    doc
      .fontSize(9)
      .fillColor('#555555')
      .text(
        'Mentions légales : NIONSO IA Studio est un produit édité par Himara Group. Ce document atteste la validation manuelle sur relevé réel du paiement indiqué ci-dessus. Les crédits mensuels non utilisés expirent en fin de période ; les packs de crédits sont valables 12 mois.',
        50,
        430,
        { width: 495, align: 'left' }
      );

    doc.fontSize(8).fillColor('#888888').text('NIONSO IA Studio · Un produit de Himara Group · Document généré côté serveur.', 50, 760, {
      align: 'center',
      width: 495,
    });

    doc.end();
  });
}
