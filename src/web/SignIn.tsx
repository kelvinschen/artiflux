import { useMutation, useQueryClient } from '@tanstack/react-query'
import { type FormEvent, useState } from 'react'
import { errorMessage, identity, signIn } from './client.ts'
import { Brand } from './Toolbar.tsx'
import { Button } from './ui/index.tsx'

/** A shared server knows people by the token its administrator gave them. */
export function SignIn() {
  const client = useQueryClient()
  const [token, setToken] = useState('')
  const enter = useMutation({
    mutationFn: signIn,
    onSuccess: () => client.invalidateQueries({ queryKey: identity.queryKey }),
  })
  function submit(e: FormEvent) {
    e.preventDefault()
    if (token.trim() && !enter.isPending) enter.mutate(token)
  }
  return (
    <div className="gate">
      <main className="recent sign-in">
        <Brand />
        <h1>登录</h1>
        <form onSubmit={submit}>
          <label htmlFor="token">访问令牌</label>
          <input
            id="token"
            type="password"
            autoComplete="current-password"
            value={token}
            aria-invalid={enter.isError || undefined}
            aria-describedby="token-help"
            onChange={(e) => {
              setToken(e.target.value)
              if (enter.isError) enter.reset()
            }}
          />
          <p id="token-help" role={enter.isError ? 'alert' : undefined}>
            {enter.isError ? errorMessage(enter.error) : '向服务器管理员索取，登录状态保留 30 天。'}
          </p>
          <Button type="submit" className="primary" disabled={!token.trim() || enter.isPending}>
            登录
          </Button>
        </form>
      </main>
    </div>
  )
}
