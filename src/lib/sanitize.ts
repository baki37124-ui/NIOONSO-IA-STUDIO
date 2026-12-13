export function sanitizeSvgMarkup(raw: string): string {
  if (typeof raw !== 'string') return '';
  let cleaned = raw
    .replace(/<script[\s\S]*?<\/script>/gi, '')
    .replace(/<foreignObject[\s\S]*?<\/foreignObject>/gi, '')
    .replace(/<(iframe|object|embed|applet|meta|link|base|form|input|textarea|button)\b[\s\S]*?(?:<\/\1>|\/?>)/gi, '')
    .replace(/<style[\s\S]*?<\/style>/gi, (block) => {
      if (/@import|expression\s*\(|javascript:|vbscript:|behavior\s*:|-moz-binding/i.test(block)) {
        return '';
      }
      return block.replace(/url\s*\(\s*(['"]?)\s*(?:javascript:|vbscript:|data:text\/html|https?:\/\/|\/\/)[^)]*\)/gi, 'none');
    })
    .replace(/\s+on[a-z]+\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]+)/gi, '')
    .replace(/\s+(?:xlink:)?href\s*=\s*(?:"\s*(?:javascript:|vbscript:|data:text\/html|https?:\/\/|\/\/)[^"]*"|'\s*(?:javascript:|vbscript:|data:text\/html|https?:\/\/|\/\/)[^']*')/gi, '')
    .replace(/\s+src\s*=\s*(?:"\s*(?:javascript:|vbscript:|data:text\/html|https?:\/\/|\/\/)[^"]*"|'\s*(?:javascript:|vbscript:|data:text\/html|https?:\/\/|\/\/)[^']*')/gi, '');

  const svgStart = cleaned.search(/<svg\b/i);
  const svgEnd = cleaned.toLowerCase().lastIndexOf('</svg>');
  if (svgStart === -1 || svgEnd === -1) return '';
  cleaned = cleaned.slice(svgStart, svgEnd + 6);
  return cleaned;
}

export function svgToSafeDataUrl(rawSvg: string): string | null {
  const safe = sanitizeSvgMarkup(rawSvg);
  if (!safe) return null;
  try {
    const bytes = new TextEncoder().encode(safe);
    let binary = '';
    for (let i = 0; i < bytes.length; i++) {
      binary += String.fromCharCode(bytes[i]);
    }
    return `data:image/svg+xml;base64,${btoa(binary)}`;
  } catch {
    return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(safe)}`;
  }
}

export function toSafeExternalHref(rawUrl: string | null | undefined): string | null {
  if (!rawUrl || typeof rawUrl !== 'string') return null;
  try {
    const parsed = new URL(rawUrl.trim());
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
      return null;
    }
    if (parsed.username || parsed.password) {
      return null;
    }
    return parsed.toString();
  } catch {
    return null;
  }
}

export function safeJsonParse<T>(raw: string | null | undefined, fallback: T): T {
  if (!raw || typeof raw !== 'string') return fallback;
  try {
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}
