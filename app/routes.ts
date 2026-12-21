import { type RouteConfig, index, layout, route } from "@react-router/dev/routes";

export default [
  route("login", "routes/login.tsx"),
  layout("routes/console.tsx", [index("routes/photos.tsx")]),
] satisfies RouteConfig;
