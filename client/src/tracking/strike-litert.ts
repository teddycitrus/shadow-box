import { add, author, concat, conv2d, fullyConnected, pad, relu, reshape, Tensor } from '@litertjs/core';
import { netCount, STEPS, type Weights } from './strike-net.ts';

const N = 48;

/**
 * Builds the strike network for LiteRT, so it runs on the same optimized kernels as the pose model
 * (well under a millisecond for both hands, against several in plain JavaScript). Takes both hands
 * at once: pictures as [2, 48, 48, 5] and joints as [2, 135]; returns four raw outputs per hand.
 */
export async function compileStrikeNet(w: Weights): Promise<(im: Float32Array, joints: Float32Array) => Promise<Float32Array>> {
  const t = (data: Float32Array, shape: number[]) => new Tensor(data, shape);
  // PyTorch keeps filters as [out, in, h, w]; here the input channel comes last.
  const filter = (name: string) => {
    const { shape: [o, c, h, k], data } = w[`${name}.weight`];
    const out = new Float32Array(data.length);
    let i = 0;
    for (let a = 0; a < o; a++) for (let y = 0; y < h; y++) for (let x = 0; x < k; x++) for (let b = 0; b < c; b++) out[i++] = data[((a * c + b) * h + y) * k + x];
    return t(out, [o, h, k, c]);
  };
  // The same for the first dense layer, which reads the flattened last picture.
  const flat = (net: string) => {
    const { shape: [o, n], data } = w[`${net}f1.weight`];
    const c = w[`${net}c4.weight`].shape[0], side = Math.sqrt(n / c);
    const out = new Float32Array(data.length);
    let i = 0;
    for (let a = 0; a < o; a++) for (let y = 0; y < side; y++) for (let x = 0; x < side; x++) for (let b = 0; b < c; b++) out[i++] = data[a * n + (b * side + y) * side + x];
    return t(out, [o, n]);
  };
  const bias = (name: string) => t(w[`${name}.bias`].data, [w[`${name}.bias`].data.length]);
  const dense = (name: string) => [t(w[`${name}.weight`].data, w[`${name}.weight`].shape), bias(name)] as const;
  const conv = (x: Tensor, name: string, p: number) =>
    relu(conv2d(pad(x, [[0, 0], [p, p], [p, p], [0, 0]]), filter(name), { strideH: 2, strideW: 2, padding: 'VALID', bias: bias(name) }));
  const fc = (x: Tensor, [weights, b]: readonly [Tensor, Tensor]) => fullyConnected(x, weights, b);
  const wide = w['0.f1.weight'].shape[1];
  const nets = Array.from({ length: netCount(w) }, (_, i) => `${i}.`);

  const net = author((im: Tensor, joints: Tensor) => {
    const outs = nets.map((n) => {
      const x = conv(conv(conv(conv(im, `${n}c1`, 2), `${n}c2`, 1), `${n}c3`, 1), `${n}c4`, 1);
      const a = relu(fc(reshape(x, [2, wide]), [flat(n), bias(`${n}f1`)]));
      const b = relu(fc(relu(fc(joints, dense(`${n}k1`))), dense(`${n}k2`)));
      return fc(relu(fc(concat([a, b], 1), dense(`${n}m`))), dense(`${n}o`));
    });
    return outs.reduce((a, b) => add(a, b));
  }, { accelerator: 'wasm', cpuOptions: { numThreads: 1 } });

  return async (im, joints) => {
    const a = new Tensor(im, [2, N, N, STEPS.length]), b = new Tensor(joints, [2, joints.length / 2]);
    const r = await net.run(a, b);
    const o = (Array.isArray(r) ? r[0] : r) as Tensor;
    const out = Float32Array.from(o.toTypedArray() as Float32Array, (v) => v / nets.length);
    for (const x of [o, a, b]) x.delete();
    return out;
  };
}
