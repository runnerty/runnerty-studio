import ELK from 'elkjs/lib/elk.bundled.js';

// Imported on demand by the canvas and the map. Both can share one layout engine.
export const elk = new ELK();
