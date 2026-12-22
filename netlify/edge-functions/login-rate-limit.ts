// Limits password attempts on the WhatsApp bridge login: at most 10 tries per minute
// per visitor (IP + domain). Extra requests get HTTP 429 from Netlify before reaching the API.
import type { Config } from "@netlify/edge-functions";

export default async () => {
  return; // let the request continue; Netlify enforces the rate limit below
};

export const config: Config = {
  path: "/api/bridge/login",
  rateLimit: {
    windowLimit: 10,
    windowSize: 60,
    aggregateBy: ["ip", "domain"],
  },
};
