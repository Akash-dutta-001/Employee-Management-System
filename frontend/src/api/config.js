// Single place for the backend URL.
// Set VITE_API_URL in .env.development / your Vercel project settings.
export const API_URL =
  import.meta.env.VITE_API_URL ||
  "https://employeehub-backend-y0or.onrender.com/api";
