import { type RouteConfig, index, layout, route } from "@react-router/dev/routes";

export default [
  route("login", "routes/login.tsx"),
  // Outside the console layout: the harness lives in a repository, not in an Iris instance,
  // so it needs no Iris sign-in.
  route("harness", "routes/harness.tsx"),
  layout("routes/console.tsx", [index("routes/photos.tsx")]),
] satisfies RouteConfig;
