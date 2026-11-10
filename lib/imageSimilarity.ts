// Small color thumbnails compare composition, independently of file name or encoding.
export const fingerprintSize = 16;
export const fingerprintLength = fingerprintSize * fingerprintSize * 3;
export const similarImageThreshold = 0.085;

function smoothFingerprint(value: string) {
  const result = new Float64Array(fingerprintLength);
  for (let y = 0; y < fingerprintSize; y++) {
    for (let x = 0; x < fingerprintSize; x++) {
      for (let dy = -1; dy <= 1; dy++) {
        for (let dx = -1; dx <= 1; dx++) {
          const sx = Math.max(0, Math.min(fingerprintSize - 1, x + dx));
          const sy = Math.max(0, Math.min(fingerprintSize - 1, y + dy));
          const weight = (dx === 0 ? 2 : 1) * (dy === 0 ? 2 : 1) / 16;
          for (let channel = 0; channel < 3; channel++) {
            result[(y * fingerprintSize + x) * 3 + channel] +=
              value.charCodeAt((sy * fingerprintSize + sx) * 3 + channel) * weight;
          }
        }
      }
    }
  }
  return result;
}

function luminance(values: Float64Array, index: number) {
  return values[index] * 0.299 + values[index + 1] * 0.587 + values[index + 2] * 0.114;
}

export function imageDifference(a: string, b: string) {
  if (a.length !== fingerprintLength || b.length !== fingerprintLength) {
    return Infinity;
  }
  let squared = 0;
  for (let index = 0; index < a.length; index++) {
    squared += (a.charCodeAt(index) - b.charCodeAt(index)) ** 2;
  }
  const directDifference = Math.sqrt(squared / a.length) / 255;
  if (directDifference <= similarImageThreshold || directDifference > 0.15) return directDifference;

  // Small borders and resampling shift thin strokes between thumbnail pixels.
  // Only accept the softened comparison when the spatial pattern also agrees.
  const left = smoothFingerprint(a);
  const right = smoothFingerprint(b);
  let softenedSquared = 0;
  let meanLeft = 0;
  let meanRight = 0;
  for (let index = 0; index < a.length; index += 3) {
    meanLeft += luminance(left, index);
    meanRight += luminance(right, index);
    for (let channel = 0; channel < 3; channel++) {
      softenedSquared += (left[index + channel] - right[index + channel]) ** 2;
    }
  }
  const softenedDifference = Math.sqrt(softenedSquared / a.length) / 255;
  if (softenedDifference > similarImageThreshold) return directDifference;
  meanLeft /= fingerprintSize ** 2;
  meanRight /= fingerprintSize ** 2;
  let covariance = 0;
  let varianceLeft = 0;
  let varianceRight = 0;
  for (let index = 0; index < a.length; index += 3) {
    const dl = luminance(left, index) - meanLeft;
    const dr = luminance(right, index) - meanRight;
    covariance += dl * dr;
    varianceLeft += dl * dl;
    varianceRight += dr * dr;
  }
  const denominator = Math.sqrt(varianceLeft * varianceRight);
  return denominator > 0 && covariance / denominator >= 0.8
    ? softenedDifference : directDifference;
}
