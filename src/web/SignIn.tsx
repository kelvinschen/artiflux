import { useMutation, useQueryClient } from '@tanstack/react-query'
import { DetailedError } from 'hono/client'
import { type FormEvent, useState } from 'react'
import { Brand } from './Brand.tsx'
import { errorMessage, identity, signedOut, signIn } from './client.ts'
import { Button } from './ui/index.tsx'
import './SignIn.css'

/** A shared server knows people by the token its administrator gave them. */
export function SignIn({ error }: { error: Error | null }) {
  const sso = error instanceof DetailedError && error.detail?.data?.error?.signIn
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
  const problem =
    enter.error && (signedOut(enter.error) ? '令牌无效或已停用，请核对后重试。' : errorMessage(enter.error))
  return (
    <div className="gate">
      <main className="sign-in">
        <Brand />
        <h1>登录</h1>
        {sso ? (
          <div>
            <p>请在新页面完成登录，再回到这里继续。</p>
            <a href={sso} target="_blank" rel="noreferrer">
              使用团队账号登录
            </a>
            <Button className="primary" onClick={() => client.invalidateQueries({ queryKey: identity.queryKey })}>
              已完成登录
            </Button>
          </div>
        ) : (
          <form onSubmit={submit}>
            <label htmlFor="token">访问令牌</label>
            <input
              id="token"
              className="field"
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
            <p id="token-help" role={problem ? 'alert' : undefined}>
              {problem || '向服务器管理员索取，登录状态保留 30 天。'}
            </p>
            <Button type="submit" className="primary" disabled={!token.trim() || enter.isPending}>
              登录
            </Button>
          </form>
        )}
      </main>
    </div>
  )
}
