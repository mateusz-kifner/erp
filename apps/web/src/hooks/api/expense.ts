// Ported from the legacy `src/hooks/api/expense.ts` (the legacy barrel
// carried it; the stage-A trim dropped it because the expense router was
// not mounted yet — added back with the stage-B expense port). The
// ported expense page components call `trpc.expense.*` directly, exactly
// like their legacy counterparts; this module keeps the api-barrel
// parity for pages/components that use `api.expense.*`.
import { trpc } from "@/lib/trpc"
import queryDefaults from "./queryDefaults"

function useGetById(id: number | null) {
  return trpc.expense.getById.useQuery(id as number, {
    enabled: id !== null,
    ...queryDefaults,
  })
}
type UseTRPCMutationCreateOptions = Parameters<
  typeof trpc.expense.create.useMutation
>[0]

function useCreate(opts?: UseTRPCMutationCreateOptions) {
  const mutation = trpc.expense.create.useMutation(opts)
  return {
    ...mutation,
    createExpense: mutation.mutate,
    createExpenseAsync: mutation.mutateAsync,
  }
}

type UseTRPCMutationUpdateOptions = Parameters<
  typeof trpc.expense.update.useMutation
>[0]

function useUpdate(opts?: UseTRPCMutationUpdateOptions) {
  const mutation = trpc.expense.update.useMutation(opts)
  return {
    ...mutation,
    updateExpense: mutation.mutate,
    updateExpenseAsync: mutation.mutateAsync,
  }
}

type UseTRPCMutationDeleteOptions = Parameters<
  typeof trpc.expense.deleteById.useMutation
>[0]

function useDelete(opts?: UseTRPCMutationDeleteOptions) {
  const mutation = trpc.expense.deleteById.useMutation(opts)
  return {
    ...mutation,
    deleteExpense: mutation.mutate,
    deleteExpenseAsync: mutation.mutateAsync,
  }
}

const apiExpense = {
  useCreate,
  useDelete,
  useGetById,
  useUpdate,
}

export default apiExpense
