import { existsSync } from "node:fs";

if (existsSync(".git") && !process.env.CI && process.env.NODE_ENV !== "production" && process.env.HUSKY !== "0") {
  const { default: install } = await import("husky");
  const error = install();
  if (error) throw new Error(error);
}
