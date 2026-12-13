import React, { useEffect, useRef, useState } from 'react';
import * as THREE from 'three';
import { Box, Download, Loader2, RotateCcw } from 'lucide-react';
import { safeFetch } from '../../lib/safeFetch';
import type { UserProfile } from '../../types';

interface Primitive3DObject {
  name: string;
  shape: 'box' | 'sphere' | 'cylinder' | 'cone' | 'torus' | 'dodecahedron';
  position: [number, number, number];
  rotation: [number, number, number];
  scale: [number, number, number];
  colorHex: string;
  roughness: number;
  metalness: number;
}

interface ThreeDResult {
  sceneTitle: string;
  description: string;
  backgroundHex: string;
  objects: Primitive3DObject[];
  textureNotes: string;
  modelingTips: string;
  model: string;
}

interface ThreeDStudioProps {
  user: UserProfile | null;
  projectId: string | null;
  onUserRefresh: (u: UserProfile) => void;
  onOpenAuth: () => void;
  onOpenPricing: () => void;
}

function buildGeometry(shape: Primitive3DObject['shape']): THREE.BufferGeometry {
  switch (shape) {
    case 'sphere':
      return new THREE.SphereGeometry(0.6, 28, 20);
    case 'cylinder':
      return new THREE.CylinderGeometry(0.5, 0.5, 1, 24);
    case 'cone':
      return new THREE.ConeGeometry(0.55, 1.1, 24);
    case 'torus':
      return new THREE.TorusGeometry(0.55, 0.18, 16, 40);
    case 'dodecahedron':
      return new THREE.DodecahedronGeometry(0.65);
    default:
      return new THREE.BoxGeometry(1, 1, 1);
  }
}

export const ThreeDStudio: React.FC<ThreeDStudioProps> = ({
  user,
  projectId,
  onUserRefresh,
  onOpenAuth,
  onOpenPricing,
}) => {
  const [category, setCategory] = useState<'product' | 'architecture' | 'character' | 'logo_badge'>('product');
  const [prompt, setPrompt] = useState('');
  const [finish, setFinish] = useState<'standard' | 'metallic' | 'wireframe'>('standard');
  const [autoRotate, setAutoRotate] = useState(true);
  const [loading, setLoading] = useState(false);
  const [result, setResult] = useState<ThreeDResult | null>(null);
  const [webglError, setWebglError] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const mountRef = useRef<HTMLDivElement | null>(null);
  const rotRef = useRef({ x: 0.3, y: 0.6, zoom: 5.5, dragging: false, lastX: 0, lastY: 0 });

  useEffect(() => {
    const container = mountRef.current;
    if (!container || !result) return;

    let renderer: THREE.WebGLRenderer;
    try {
      renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'default' });
    } catch {
      setWebglError(true);
      return;
    }
    setWebglError(false);

    const width = container.clientWidth || 640;
    const height = container.clientHeight || 380;
    renderer.setSize(width, height);
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    container.replaceChildren(renderer.domElement);

    const handleLost = (e: Event) => {
      e.preventDefault();
      setWebglError(true);
    };
    const handleRestored = () => setWebglError(false);
    renderer.domElement.addEventListener('webglcontextlost', handleLost);
    renderer.domElement.addEventListener('webglcontextrestored', handleRestored);

    const scene = new THREE.Scene();
    scene.background = new THREE.Color(result.backgroundHex || '#181410');
    scene.fog = new THREE.FogExp2(result.backgroundHex || '#181410', 0.045);

    const camera = new THREE.PerspectiveCamera(45, width / height, 0.1, 100);
    // Three-point studio lighting
    const keyLight = new THREE.DirectionalLight('#fff2d6', 1.8);
    keyLight.position.set(4, 6, 5);
    const fillLight = new THREE.AmbientLight('#b8d4ff', 0.65);
    const rimLight = new THREE.DirectionalLight('#f2b705', 1.2);
    rimLight.position.set(-4, 3, -5);
    scene.add(keyLight, fillLight, rimLight);

    const group = new THREE.Group();
    const disposables: { geo: THREE.BufferGeometry; mat: THREE.Material }[] = [];

    for (const obj of result.objects) {
      const geo = buildGeometry(obj.shape);
      const mat = new THREE.MeshStandardMaterial({
        color: obj.colorHex || '#F2B705',
        roughness: finish === 'metallic' ? 0.18 : obj.roughness,
        metalness: finish === 'metallic' ? 0.92 : obj.metalness,
        wireframe: finish === 'wireframe',
      });
      const mesh = new THREE.Mesh(geo, mat);
      mesh.position.set(...obj.position);
      mesh.rotation.set(...obj.rotation);
      mesh.scale.set(...obj.scale);
      group.add(mesh);
      disposables.push({ geo, mat });
    }
    scene.add(group);

    let frameId = 0;
    const animate = () => {
      if (autoRotate && !rotRef.current.dragging) {
        rotRef.current.y += 0.008;
      }
      const r = rotRef.current.zoom;
      camera.position.x = r * Math.sin(rotRef.current.y) * Math.cos(rotRef.current.x);
      camera.position.y = r * Math.sin(rotRef.current.x);
      camera.position.z = r * Math.cos(rotRef.current.y) * Math.cos(rotRef.current.x);
      camera.lookAt(0, 0, 0);
      renderer.render(scene, camera);
      frameId = requestAnimationFrame(animate);
    };
    animate();

    const onResize = () => {
      if (!mountRef.current) return;
      const nw = mountRef.current.clientWidth || 640;
      const nh = mountRef.current.clientHeight || 380;
      camera.aspect = nw / nh;
      camera.updateProjectionMatrix();
      renderer.setSize(nw, nh);
    };
    window.addEventListener('resize', onResize);

    return () => {
      cancelAnimationFrame(frameId);
      window.removeEventListener('resize', onResize);
      renderer.domElement.removeEventListener('webglcontextlost', handleLost);
      renderer.domElement.removeEventListener('webglcontextrestored', handleRestored);
      for (const d of disposables) {
        d.geo.dispose();
        d.mat.dispose();
      }
      renderer.dispose();
    };
  }, [result, finish, autoRotate]);

  const handleGenerate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user) return onOpenAuth();
    setError(null);
    setLoading(true);
    const res = await safeFetch<ThreeDResult & { user?: UserProfile }>('/api/studios/3d', {
      method: 'POST',
      body: JSON.stringify({ category, prompt, projectId }),
    });
    setLoading(false);
    if (!res.ok || !res.data) {
      if (res.status === 402) onOpenPricing();
      setError(res.error || 'Erreur 3D Studio.');
      return;
    }
    if (res.data.user) onUserRefresh(res.data.user);
    setResult(res.data);
  };

  const exportObj = () => {
    if (!result) return;
    const lines = [`# NIONSO 3D Studio — ${result.sceneTitle}`, `# Généré par IA`];
    let vOffset = 1;
    for (const obj of result.objects) {
      const geo = buildGeometry(obj.shape);
      const pos = geo.getAttribute('position');
      const idx = geo.getIndex();
      const matrix = new THREE.Matrix4().compose(
        new THREE.Vector3(...obj.position),
        new THREE.Quaternion().setFromEuler(new THREE.Euler(...obj.rotation)),
        new THREE.Vector3(...obj.scale)
      );
      lines.push(`o ${obj.name.replace(/\s+/g, '_')}`);
      const v = new THREE.Vector3();
      for (let i = 0; i < pos.count; i++) {
        v.fromBufferAttribute(pos, i).applyMatrix4(matrix);
        lines.push(`v ${v.x.toFixed(4)} ${v.y.toFixed(4)} ${v.z.toFixed(4)}`);
      }
      if (idx) {
        for (let i = 0; i < idx.count; i += 3) {
          lines.push(`f ${idx.getX(i) + vOffset} ${idx.getX(i + 1) + vOffset} ${idx.getX(i + 2) + vOffset}`);
        }
      } else {
        for (let i = 0; i < pos.count; i += 3) {
          lines.push(`f ${i + vOffset} ${i + 1 + vOffset} ${i + 2 + vOffset}`);
        }
      }
      vOffset += pos.count;
      geo.dispose();
    }
    const blob = new Blob([lines.join('\n')], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${result.sceneTitle.toLowerCase().replace(/[^a-z0-9]+/g, '-')}.obj`;
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="space-y-6">
      <div>
        <h1 className="flex items-center gap-2 font-display text-lg font-bold">
          <Box className="h-5 w-5 text-[#B8860B]" />
          <span>3D Studio — Modélisation WebGL & Export .OBJ</span>
        </h1>
        <p className="text-xs opacity-75">
          Générez des objets et architectures 3D interactifs à 360°, changez les matériaux PBR et exportez en Wavefront .OBJ (3 crédits).
        </p>
      </div>

      {error && <div className="rounded-xl bg-red-50 p-3 text-xs text-red-900 dark:bg-red-950/60 dark:text-red-200">{error}</div>}

      <form onSubmit={handleGenerate} className="space-y-3 rounded-2xl border border-[#C9A227]/35 bg-white/90 p-5 text-xs dark:bg-[#1E1912]">
        <select
          value={category}
          onChange={(e) => setCategory(e.target.value as typeof category)}
          className="w-full rounded-xl border border-[#C9A227]/35 px-3 py-2 font-medium sm:w-72 dark:bg-[#262016]"
        >
          <option value="product">Produit / Packaging / Prototype</option>
          <option value="architecture">Architecture / Pavillon / Stand</option>
          <option value="logo_badge">Trophée / Emblème 3D</option>
          <option value="character">Sculpture / Mascotte stylisée</option>
        </select>

        <textarea
          required
          rows={3}
          value={prompt}
          onChange={(e) => setPrompt(e.target.value)}
          placeholder="Décrivez votre modèle 3D (ex. Flacon de parfum doré avec bouchon facetté sur socle en bois sombre)..."
          className="w-full rounded-xl border border-[#C9A227]/35 p-3 dark:bg-[#262016]"
        />

        <button
          type="submit"
          disabled={loading}
          className="inline-flex items-center gap-2 rounded-xl bg-[#3B2A1A] px-4 py-2.5 font-semibold text-[#FFF8E7] dark:bg-[#F2B705] dark:text-[#1A1A1A]"
        >
          {loading ? <Loader2 className="h-4 w-4 animate-spin" /> : <Box className="h-4 w-4" />}
          <span>{loading ? 'Modélisation 3D…' : 'Générer la scène 3D (3 cr.)'}</span>
        </button>
      </form>

      {result && (
        <div className="space-y-4">
          <div className="relative overflow-hidden rounded-2xl border border-[#C9A227]/35 bg-[#181410]">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-white/10 bg-black/45 px-4 py-2.5 text-xs text-[#FFF8E7]">
              <span className="font-bold">{result.sceneTitle} ({result.objects.length} pièces)</span>
              <div className="flex flex-wrap items-center gap-1.5">
                {(['standard', 'metallic', 'wireframe'] as const).map((f) => (
                  <button
                    key={f}
                    type="button"
                    onClick={() => setFinish(f)}
                    className={`rounded-lg px-2.5 py-1 font-medium ${finish === f ? 'bg-[#F2B705] text-[#1A1A1A]' : 'bg-white/10'}`}
                  >
                    {f === 'standard' ? 'Standard' : f === 'metallic' ? 'Métal' : 'Filaire'}
                  </button>
                ))}
                <button
                  type="button"
                  onClick={() => setAutoRotate((a) => !a)}
                  className="rounded-lg bg-white/10 px-2.5 py-1"
                >
                  {autoRotate ? 'Rotation: On' : 'Rotation: Off'}
                </button>
                <button
                  type="button"
                  onClick={() => {
                    rotRef.current = { x: 0.3, y: 0.6, zoom: 5.5, dragging: false, lastX: 0, lastY: 0 };
                  }}
                  aria-label="Réinitialiser la caméra"
                  className="rounded-lg bg-white/10 p-1.5"
                >
                  <RotateCcw className="h-3.5 w-3.5" />
                </button>
                <button
                  type="button"
                  onClick={exportObj}
                  className="inline-flex items-center gap-1 rounded-lg bg-[#14532D] px-3 py-1 font-semibold text-white"
                >
                  <Download className="h-3.5 w-3.5" />
                  <span>Export .OBJ</span>
                </button>
              </div>
            </div>

            {webglError ? (
              <div className="flex h-[360px] items-center justify-center p-6 text-center text-xs text-[#FFF8E7]/80">
                Rendu WebGL indisponible dans ce navigateur. Vous pouvez tout de même télécharger la géométrie .OBJ ci-dessus.
              </div>
            ) : (
              <div
                ref={mountRef}
                onPointerDown={(e) => {
                  rotRef.current.dragging = true;
                  rotRef.current.lastX = e.clientX;
                  rotRef.current.lastY = e.clientY;
                }}
                onPointerMove={(e) => {
                  if (!rotRef.current.dragging) return;
                  const dx = e.clientX - rotRef.current.lastX;
                  const dy = e.clientY - rotRef.current.lastY;
                  rotRef.current.y -= dx * 0.01;
                  rotRef.current.x = Math.max(-1.2, Math.min(1.2, rotRef.current.x + dy * 0.01));
                  rotRef.current.lastX = e.clientX;
                  rotRef.current.lastY = e.clientY;
                }}
                onPointerUp={() => {
                  rotRef.current.dragging = false;
                }}
                onWheel={(e) => {
                  rotRef.current.zoom = Math.max(2.5, Math.min(12, rotRef.current.zoom + e.deltaY * 0.004));
                }}
                className="h-[380px] w-full cursor-grab active:cursor-grabbing"
              />
            )}
          </div>

          <div className="grid gap-4 rounded-2xl border border-[#C9A227]/30 bg-white/90 p-4 text-xs md:grid-cols-2 dark:bg-[#1E1912]">
            <div>
              <h3 className="font-bold text-[#B8860B]">Description & Textures</h3>
              <p className="mt-1 leading-relaxed">{result.description}</p>
              <p className="mt-2 opacity-80">{result.textureNotes}</p>
            </div>
            <div>
              <h3 className="font-bold text-[#B8860B]">Pièces de l’assemblage</h3>
              <div className="mt-1.5 flex flex-wrap gap-2">
                {result.objects.map((o, idx) => (
                  <span key={idx} className="font-mono text-[11px] opacity-85">
                    {o.name} ({o.shape})
                    {idx < result.objects.length - 1 ? ' ·' : ''}
                  </span>
                ))}
              </div>
              <div className="mt-2 text-[11px] opacity-70">Généré par IA · {result.model}</div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
