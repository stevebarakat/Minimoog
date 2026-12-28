import hosting from "./vercel.json";

// vercel.json is the authoritative production HTTP policy. Apache's copy is
// generated/checked by scripts/security-policy.check.mjs; HTML has no CSP meta.
export const productionHeaders: Record<string, string> = Object.fromEntries(
  hosting.headers.flatMap(rule => rule.headers.map(header => [header.key, header.value]))
);
export const productionCsp = productionHeaders["Content-Security-Policy"];

// Only HMR sockets and HTTP development differ. The current Vite pipeline
// needs neither JavaScript eval nor inline script permission.
export const developmentCsp = productionCsp
  .replace("connect-src 'self'", "connect-src 'self' ws: wss:")
  .replace(/;\s*upgrade-insecure-requests;?/, ";");
