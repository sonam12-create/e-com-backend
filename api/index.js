// Vercel function. `npm run build` (tsc) runs first; this re-exports the compiled handler,
// so decorator metadata comes from tsc exactly as in `npm start`.
export { default } from '../dist/vercel.js';
