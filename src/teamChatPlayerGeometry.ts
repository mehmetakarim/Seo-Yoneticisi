export type PlayerPoint = { x: number; y: number };
export type PlayerBox = PlayerPoint & { width: number };
export type PlayerCorner = "nw" | "ne" | "sw" | "se";
export type PlayerBounds = {
  width: number;
  height: number;
  chromeHeight: number;
  borderWidth: number;
};

export const defaultPlayerWidth = 480;
export const playerInset = 16;
const videoRatio = 9 / 16;

function clamp(value: number, min: number, max: number) {
  return Math.max(min, Math.min(value, max));
}

export function playerHeight(width: number, bounds: PlayerBounds) {
  return bounds.chromeHeight + Math.max(0, width - bounds.borderWidth) * videoRatio;
}

function widthForRoom(width: number, height: number, bounds: PlayerBounds) {
  if (height < bounds.chromeHeight) return 0;
  const heightLimit = (height - bounds.chromeHeight) / videoRatio + bounds.borderWidth;
  return Math.max(0, Math.min(width, heightLimit));
}

export function playerWidthRange(bounds: PlayerBounds) {
  const max = widthForRoom(bounds.width - 2 * playerInset, bounds.height - 2 * playerInset, bounds);
  return { min: Math.min(defaultPlayerWidth, max), max };
}

export function fitPlayerBox(box: PlayerBox, bounds: PlayerBounds): PlayerBox {
  const { min, max } = playerWidthRange(bounds);
  const width = clamp(box.width, min, max);
  return {
    x: clamp(box.x, playerInset, bounds.width - playerInset - width),
    y: clamp(box.y, playerInset, bounds.height - playerInset - playerHeight(width, bounds)),
    width,
  };
}

export function resizePlayerBox(
  box: PlayerBox,
  corner: PlayerCorner,
  delta: PlayerPoint,
  bounds: PlayerBounds,
): PlayerBox {
  const start = fitPlayerBox(box, bounds);
  const west = corner === "nw" || corner === "sw";
  const north = corner === "nw" || corner === "ne";
  const anchorX = west ? start.x + start.width : start.x;
  const anchorY = north ? start.y + playerHeight(start.width, bounds) : start.y;
  const roomWidth = west ? anchorX - playerInset : bounds.width - playerInset - anchorX;
  const roomHeight = north ? anchorY - playerInset : bounds.height - playerInset - anchorY;
  const max = widthForRoom(roomWidth, roomHeight, bounds);
  const min = Math.min(defaultPlayerWidth, max);
  const outwardX = west ? -delta.x : delta.x;
  const outwardY = north ? -delta.y : delta.y;
  // Project motion onto the corner's 16:9 path so both axes can drive the size.
  const change = (outwardX + outwardY * videoRatio) / (1 + videoRatio ** 2);
  const width = clamp(start.width + change, min, max);
  return {
    x: west ? anchorX - width : anchorX,
    y: north ? anchorY - playerHeight(width, bounds) : anchorY,
    width,
  };
}
