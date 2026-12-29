export const API_BASE_URL = (
  process.env.NEXT_PUBLIC_API_URL || "http://localhost:8080"
).replace(/\/+$/, "");

export const DEV_HELPERS_ENABLED =
  process.env.NEXT_PUBLIC_ENABLE_DEV_HELPERS !== "false";
