import { useMutation, type UseMutationOptions } from "@tanstack/react-query"

// react-query v5 takes a single options object (the legacy v3-style
// `useMutation(fn, options)` two-argument form is gone). The upload
// endpoint itself (/api/upload) is the file domain's TanStack Start
// server route (ported in stage E from the legacy Next API route —
// apps/web/src/routes/api/upload.ts).
const useUploadMutation = (
  options?: Omit<
    UseMutationOptions<Response, unknown, FormData, unknown>,
    "mutationFn"
  >
) => {
  return useMutation<Response, unknown, FormData, unknown>({
    mutationFn: (formData: FormData) => {
      return fetch("/api/upload", {
        method: "POST",
        body: formData,
      })
    },
    ...options,
  })
}

export default useUploadMutation
