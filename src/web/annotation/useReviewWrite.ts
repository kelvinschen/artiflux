import { useMutation, useQueryClient } from '@tanstack/react-query'
import { DetailedError } from 'hono/client'
import { useState } from 'react'
import { errorMessage } from '../client.ts'

export const requestId = () =>
  Array.from(crypto.getRandomValues(new Uint8Array(12)), (n) => n.toString(16).padStart(2, '0')).join('')

/** One write of the reviewer. Without a receipt it stays locked and can only be repeated as it was. */
export function useReviewWrite<Input, Output>(mutationFn: (input: Input) => Promise<Output>) {
  const client = useQueryClient()
  const refresh = () => client.invalidateQueries({ queryKey: ['review'] })
  const [retry, setRetry] = useState<Input>()
  const write = useMutation({
    mutationFn,
    onSuccess: async () => {
      await refresh()
      setRetry(undefined)
    },
    onError(error, request) {
      const status = error instanceof DetailedError && error.statusCode
      if (error instanceof DetailedError && error.detail?.data?.error?.code === 'SHARED')
        void client.invalidateQueries({ queryKey: ['head'] })
      if (status >= 400 && status < 500 && status !== 408) return
      setRetry(request)
    },
  })
  return {
    ...write,
    retry,
    warning:
      write.error instanceof DetailedError ? errorMessage(write.error) : retry && '提交结果未确认，可安全重试',
    locked: write.isPending || !!retry,
    cancel() {
      // A missing receipt doesn't mean the server discarded the write.
      if (retry) {
        setRetry(undefined)
        void refresh()
      }
      write.reset()
    },
  }
}
