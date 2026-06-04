export type { NormalizedCardDoc, NormalizedDoc, NormalizedSetDoc } from "./pass-normalize.js";
export { normalizePass } from "./pass-normalize.js";
export { cardNormalizerPipeline, makeCardNormalizerPipeline } from "./pipeline.js";
export {
  CardNormalizerFirestoreClient,
  CardNormalizerSinkLive,
  createCardNormalizerSink,
} from "./sink.js";
