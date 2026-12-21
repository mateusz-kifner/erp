import { useMutation, type UseMutationOptions } from "@tanstack/react-query"

// react-query v5 takes a single options object (the legacy v3-style
// `useMutation(fn, options)` two-argument form is gone). The upload
// endpoint itself (/api/upload) belongs to the file domain — until that
// stage lands this mutation 404s at runtime, same as the legacy form
// would against an unmounted route.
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
