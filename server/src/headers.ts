import type { RequestHandler } from "express";

/**
 * Tells the browser what the site may do. Even if a harmful script got into a
 * page, it could not load more code or send data anywhere except to this server
 * and Supabase.
 */
export function protectionHeaders(supabaseUrl: string): RequestHandler {
  const policy = [
    "default-src 'self'",
    "script-src 'self'",
    "style-src 'self'",
    "img-src 'self' data:",
    `connect-src 'self' ${new URL(supabaseUrl).origin}`,
    "object-src 'none'",
    "base-uri 'none'",
    "form-action 'self'",
    "frame-ancestors 'none'",
  ].join("; ");

  return (req, res, next) => {
    res.set({
      "Content-Security-Policy": policy,
      "Permissions-Policy": "camera=(), geolocation=(), microphone=()",
      "Referrer-Policy": "same-origin",
      "X-Content-Type-Options": "nosniff",
      "X-Frame-Options": "DENY",
    });
    // Browsers remember this for a year, so it must not be sent over plain HTTP.
    if (req.secure) res.set("Strict-Transport-Security", "max-age=31536000");
    next();
  };
}
