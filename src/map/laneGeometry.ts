import { Lane, Side, WORLD_HEIGHT, WORLD_WIDTH } from '../config/gameConfig';

export function getLaneY(lane: Lane, x: number): number {
  const midY = WORLD_HEIGHT / 2;
  const baseEdge = 1250;
  if (x <= baseEdge || x >= WORLD_WIDTH - baseEdge) {
    return lane === 'TOP' ? midY - 75 : midY + 75;
  }
  const center = WORLD_WIDTH / 2;
  const halfSpan = center - baseEdge;
  const norm = Math.min(1, Math.abs(x - center) / halfSpan);
  const arch = Math.cos(norm * (Math.PI / 2));
  const spread = 75 + arch * 225;
  return lane === 'TOP' ? midY - spread : midY + spread;
}

export function isInBaseZone(side: Side, x: number): boolean {
  return side === 'LEFT' ? x <= 1280 : x >= WORLD_WIDTH - 1280;
}