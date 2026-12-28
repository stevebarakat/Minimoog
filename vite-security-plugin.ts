import type { Plugin } from "vite";
import { developmentCsp, productionHeaders } from "./security.config";

/** One HTTP policy per response; never inject a second policy or fake nonce. */
export function securityPlugin(): Plugin {
  return {
    name: "vite-security-plugin",
    configureServer(server) {
      server.middlewares.use((_req, res, next) => {
        for (const name of ["Content-Security-Policy", "X-Content-Type-Options", "X-Frame-Options", "X-XSS-Protection", "Referrer-Policy", "Permissions-Policy"]) {
          res.setHeader(name, name === "Content-Security-Policy" ? developmentCsp : productionHeaders[name]);
        }
        next();
      });
    },
    configurePreviewServer(server) {
      server.middlewares.use((_req, res, next) => {
        for (const [name, value] of Object.entries(productionHeaders)) res.setHeader(name, value);
        next();
      });
    },
  };
}
