import { useEffect, useRef } from 'react';
import * as THREE from 'three';

interface ArenaEmblemCanvasProps {
  /** Ref holding normalized scroll progress 0..1 — read in RAF with zero React re-renders. */
  scrollProgressRef?: React.MutableRefObject<number>;
  className?: string;
}

/**
 * Lightweight, low-RAM scroll-driven Three.js 3D centerpiece for PulsePlay.
 * - Reads `scrollProgressRef.current` directly inside RAF (0 React re-renders on scroll).
 * - Pauses automatically when off-screen (IntersectionObserver) or tab hidden.
 * - Caps DPR at 1.5, uses low-poly procedural geometry (no heavy GLTF/textures),
 *   and disposes all GPU resources cleanly on unmount.
 */
export default function ArenaEmblemCanvas({ scrollProgressRef, className = '' }: ArenaEmblemCanvasProps) {
  const mountRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const container = mountRef.current;
    if (!container) return;

    const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;

    let renderer: THREE.WebGLRenderer;
    try {
      renderer = new THREE.WebGLRenderer({
        antialias: true,
        alpha: true,
        powerPreference: 'low-power',
      });
    } catch {
      return;
    }

    const width = container.clientWidth || 420;
    const height = container.clientHeight || 360;
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.5));
    renderer.setSize(width, height);
    renderer.setClearColor(0x000000, 0);
    container.appendChild(renderer.domElement);

    const scene = new THREE.Scene();
    const camera = new THREE.PerspectiveCamera(40, width / height, 0.1, 100);
    camera.position.set(0, 0.1, 5.4);

    // Studio esports lighting
    scene.add(new THREE.AmbientLight(0x94a3b8, 0.75));

    const keyLight = new THREE.DirectionalLight(0x38bdf8, 2.6);
    keyLight.position.set(3.5, 4.5, 4.5);
    scene.add(keyLight);

    const rimLight = new THREE.PointLight(0x0071e3, 3.8, 16);
    rimLight.position.set(-3.4, -1.6, 3.2);
    scene.add(rimLight);

    const goldLight = new THREE.PointLight(0xf59e0b, 1.6, 12);
    goldLight.position.set(2.8, -2.2, 2.4);
    scene.add(goldLight);

    const root = new THREE.Group();
    scene.add(root);

    // 1. Faceted metallic icosahedron core (sleek esports gem)
    const coreGeo = new THREE.IcosahedronGeometry(1.06, 0);
    const coreMat = new THREE.MeshStandardMaterial({
      color: 0x0f172a,
      emissive: 0x003f8c,
      emissiveIntensity: 0.55,
      metalness: 0.88,
      roughness: 0.16,
      flatShading: true,
    });
    const coreMesh = new THREE.Mesh(coreGeo, coreMat);
    root.add(coreMesh);

    // 2. Precision electric-blue wireframe cage
    const wireGeo = new THREE.IcosahedronGeometry(1.22, 0);
    const wireMat = new THREE.MeshBasicMaterial({
      color: 0x38bdf8,
      wireframe: true,
      transparent: true,
      opacity: 0.36,
    });
    const wireMesh = new THREE.Mesh(wireGeo, wireMat);
    root.add(wireMesh);

    // 3. Primary championship orbital ring
    const ring1Geo = new THREE.TorusGeometry(1.75, 0.032, 14, 64);
    const ring1Mat = new THREE.MeshStandardMaterial({
      color: 0x0071e3,
      emissive: 0x0071e3,
      emissiveIntensity: 0.55,
      metalness: 0.9,
      roughness: 0.18,
    });
    const ring1 = new THREE.Mesh(ring1Geo, ring1Mat);
    ring1.rotation.set(Math.PI * 0.36, Math.PI * 0.14, 0);
    root.add(ring1);

    // 4. Secondary titanium orbital ring
    const ring2Geo = new THREE.TorusGeometry(2.06, 0.018, 12, 64);
    const ring2Mat = new THREE.MeshStandardMaterial({
      color: 0x94a3b8,
      emissive: 0x38bdf8,
      emissiveIntensity: 0.25,
      metalness: 0.92,
      roughness: 0.22,
    });
    const ring2 = new THREE.Mesh(ring2Geo, ring2Mat);
    ring2.rotation.set(-Math.PI * 0.28, 0, Math.PI * 0.22);
    root.add(ring2);

    // 5. Six orbiting tournament-node satellites (instanced geometry reuse)
    const nodeGeo = new THREE.OctahedronGeometry(0.075, 0);
    const nodeMat = new THREE.MeshStandardMaterial({
      color: 0x38bdf8,
      emissive: 0x38bdf8,
      emissiveIntensity: 0.85,
      metalness: 0.6,
      roughness: 0.2,
    });
    const nodeGroup = new THREE.Group();
    for (let i = 0; i < 6; i++) {
      const a = (i / 6) * Math.PI * 2;
      const node = new THREE.Mesh(nodeGeo, nodeMat);
      node.position.set(Math.cos(a) * 2.06, Math.sin(a * 2) * 0.38, Math.sin(a) * 2.06);
      nodeGroup.add(node);
    }
    root.add(nodeGroup);

    // Pointer parallax
    const target = { x: 0, y: 0 };
    const current = { x: 0, y: 0 };

    const onPointerMove = (e: PointerEvent) => {
      const rect = container.getBoundingClientRect();
      if (!rect.width || !rect.height) return;
      target.x = ((e.clientX - rect.left) / rect.width - 0.5) * 0.7;
      target.y = ((e.clientY - rect.top) / rect.height - 0.5) * 0.5;
    };
    const onPointerLeave = () => { target.x = 0; target.y = 0; };
    container.addEventListener('pointermove', onPointerMove, { passive: true });
    container.addEventListener('pointerleave', onPointerLeave, { passive: true });

    const onResize = () => {
      const w = container.clientWidth || 420;
      const h = container.clientHeight || 360;
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
      renderer.setSize(w, h);
      renderer.render(scene, camera);
    };
    const ro = new ResizeObserver(onResize);
    ro.observe(container);

    let visible = true;
    let rafId = 0;
    const clock = new THREE.Clock();

    const io = new IntersectionObserver(
      (entries) => { visible = entries[0]?.isIntersecting ?? true; },
      { threshold: 0.05 },
    );
    io.observe(container);

    // Initial frame for reduced-motion or immediate paint
    renderer.render(scene, camera);

    const animate = () => {
      rafId = requestAnimationFrame(animate);
      if (!visible || document.hidden) return;

      const t = clock.getElapsedTime();
      const scroll = scrollProgressRef?.current ?? 0;

      current.x += (target.x - current.x) * 0.06;
      current.y += (target.y - current.y) * 0.06;

      // Scroll-driven rotation, tilt, and subtle zoom
      const scrollSpin = scroll * Math.PI * 2.2;
      coreMesh.rotation.y = t * 0.38 + current.x + scrollSpin;
      coreMesh.rotation.x = Math.sin(t * 0.45) * 0.14 + current.y + scroll * 0.7;

      wireMesh.rotation.y = -t * 0.22 + current.x * 1.15 - scrollSpin * 0.6;
      wireMesh.rotation.x = current.y - scroll * 0.4;

      ring1.rotation.z = t * 0.24 + scroll * 1.6;
      ring1.rotation.x = Math.PI * 0.36 + scroll * 0.5;

      ring2.rotation.y = -t * 0.18 - scroll * 1.2;
      nodeGroup.rotation.y = t * 0.32 + scroll * 1.4;

      root.position.y = Math.sin(t * 1.05) * 0.07;
      const scale = 1 + Math.min(scroll, 0.4) * 0.18;
      root.scale.setScalar(scale);

      renderer.render(scene, camera);
    };

    if (!reducedMotion) {
      rafId = requestAnimationFrame(animate);
    }

    return () => {
      cancelAnimationFrame(rafId);
      io.disconnect();
      ro.disconnect();
      container.removeEventListener('pointermove', onPointerMove);
      container.removeEventListener('pointerleave', onPointerLeave);
      coreGeo.dispose();
      coreMat.dispose();
      wireGeo.dispose();
      wireMat.dispose();
      ring1Geo.dispose();
      ring1Mat.dispose();
      ring2Geo.dispose();
      ring2Mat.dispose();
      nodeGeo.dispose();
      nodeMat.dispose();
      renderer.dispose();
      if (renderer.domElement.parentNode === container) {
        container.removeChild(renderer.domElement);
      }
    };
  }, [scrollProgressRef]);

  return (
    <div
      ref={mountRef}
      aria-hidden="true"
      className={`w-full h-full select-none ${className}`}
    />
  );
}
