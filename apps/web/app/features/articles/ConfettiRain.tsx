import { useEffect, useRef } from "react";

interface Particle {
  color: string;
  drift: number;
  rotation: number;
  rotationSpeed: number;
  size: number;
  speed: number;
  sway: number;
  swayOffset: number;
  x: number;
  y: number;
}

const COLOR_TOKENS = [
  "--brand",
  "--brand-accent",
  "--status-positive",
  "--status-info",
  "--status-critical",
  "--status-caution",
] as const;

/**
 * Decorative falling confetti fixed over the article page. Respects reduced
 * motion, ignores pointer input, and stops animating while the tab is hidden.
 */
export function ConfettiRain() {
  const canvasRef = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (canvas === null) return;
    if (
      typeof window.matchMedia === "function" &&
      window.matchMedia("(prefers-reduced-motion: reduce)").matches
    ) {
      return;
    }

    const context = canvas.getContext("2d");
    if (context === null) return;

    const colors = readColors();
    const particles: Particle[] = [];
    let width = window.innerWidth;
    let height = window.innerHeight;
    let frame = 0;
    let previous = performance.now();

    const resize = () => {
      width = window.innerWidth;
      height = window.innerHeight;
      const ratio = Math.min(window.devicePixelRatio || 1, 1.5);
      canvas.width = Math.floor(width * ratio);
      canvas.height = Math.floor(height * ratio);
      context.setTransform(ratio, 0, 0, ratio, 0, 0);
    };

    const seed = () => {
      particles.length = 0;
      const count = width < 640 ? 36 : 64;
      for (let index = 0; index < count; index += 1) {
        const particle = createParticle(width, height, colors);
        particle.y = Math.random() * height;
        particles.push(particle);
      }
    };

    const draw = (now: number) => {
      const elapsed = Math.min(now - previous, 50) / 16.6667;
      previous = now;
      context.clearRect(0, 0, width, height);

      for (const particle of particles) {
        particle.y += particle.speed * elapsed;
        particle.x += (particle.drift + Math.sin(now / 900 + particle.swayOffset) * particle.sway * 0.25) * elapsed;
        particle.rotation += particle.rotationSpeed * elapsed;

        if (particle.y > height + particle.size) {
          particle.y = -particle.size * 2;
          particle.x = Math.random() * width;
        }
        if (particle.x < -20) particle.x = width + 20;
        if (particle.x > width + 20) particle.x = -20;

        context.save();
        context.translate(particle.x, particle.y);
        context.rotate(particle.rotation);
        context.fillStyle = particle.color;
        context.globalAlpha = 0.65;
        context.fillRect(-particle.size / 2, -particle.size / 4, particle.size, particle.size / 2);
        context.restore();
      }

      frame = window.requestAnimationFrame(draw);
    };

    const start = () => {
      if (frame !== 0) return;
      previous = performance.now();
      frame = window.requestAnimationFrame(draw);
    };

    const stop = () => {
      if (frame === 0) return;
      window.cancelAnimationFrame(frame);
      frame = 0;
    };

    const handleVisibility = () => {
      if (document.hidden) stop();
      else start();
    };

    const handleResize = () => {
      resize();
      seed();
    };

    resize();
    seed();
    if (!document.hidden) start();
    window.addEventListener("resize", handleResize);
    document.addEventListener("visibilitychange", handleVisibility);

    return () => {
      stop();
      window.removeEventListener("resize", handleResize);
      document.removeEventListener("visibilitychange", handleVisibility);
    };
  }, []);

  return (
    <canvas
      aria-hidden="true"
      className="pointer-events-none fixed inset-0 z-30 h-full w-full opacity-60"
      ref={canvasRef}
    />
  );
}

function createParticle(width: number, height: number, colors: readonly string[]): Particle {
  return {
    color: colors[Math.floor(Math.random() * colors.length)] ?? colors[0] ?? "hsl(48 100% 51%)",
    drift: (Math.random() - 0.5) * 0.5,
    rotation: Math.random() * Math.PI * 2,
    rotationSpeed: (Math.random() - 0.5) * 0.08,
    size: 5 + Math.random() * 5,
    speed: 0.7 + Math.random() * 1.5,
    sway: 0.4 + Math.random() * 0.9,
    swayOffset: Math.random() * Math.PI * 2,
    x: Math.random() * width,
    y: Math.random() * height - height,
  };
}

function readColors(): readonly string[] {
  const styles = getComputedStyle(document.documentElement);
  const colors = COLOR_TOKENS.map((token) => {
    const value = styles.getPropertyValue(token).trim();
    return value === "" ? "" : `hsl(${value})`;
  }).filter((color) => color !== "");
  return colors.length > 0 ? colors : ["hsl(48 100% 51%)"];
}
