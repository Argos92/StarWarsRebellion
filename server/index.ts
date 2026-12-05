import { Store } from "./store.ts";
import { createApp } from "./app.ts";
import { resolve } from "node:path";
const port = Number(process.env.PORT ?? 3000),
  production = process.env.NODE_ENV === "production";
const origin = process.env.APP_ORIGIN ?? `http://localhost:${port}`;
if (production && !origin.startsWith("https://"))
  throw new Error("Production requires APP_ORIGIN=https://…");
const store = new Store(process.env.DB_PATH ?? "data/rebellion.sqlite");
const app = createApp(store, origin, production);
app.use((_req, res, next) => {
  res.set({
    "Referrer-Policy": "no-referrer",
    "X-Content-Type-Options": "nosniff",
    "X-Frame-Options": "DENY",
  });
  next();
});
if (production) {
  const { default: express } = await import("express");
  app.use(express.static(resolve("dist")));
  app.get("/{*path}", (_req, res) => res.sendFile(resolve("dist/index.html")));
} else {
  const { createServer } = await import("vite");
  const vite = await createServer({
    server: {
      middlewareMode: true,
      hmr: { port: Number(process.env.PORT ?? 3000) + 21678 },
    },
    appType: "spa",
  });
  app.use(vite.middlewares);
}
app.listen(port, "0.0.0.0", () =>
  console.log(`Rebellion listening on port ${port}`),
);
