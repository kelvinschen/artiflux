import { useMutation } from '@tanstack/react-query'
import { useState } from 'react'
import { Brand } from './Brand.tsx'
import { connect, errorMessage, signedOut } from './client.ts'
import { Button } from './ui/index.tsx'

export function Connect({ name }: { name: string }) {
  const [code, setCode] = useState('')
  const confirm = useMutation({
    mutationFn: (approve: boolean) => connect(code, approve),
  })
  return (
    <div className="gate">
      <main className="sign-in">
        <Brand />
        <h1>授权命令行登录</h1>
        {confirm.isSuccess ? (
          <p role="status">{confirm.data.approved ? '已授权，可以返回终端。' : '已拒绝本次登录。'}</p>
        ) : (
          <form
            onSubmit={(e) => {
              e.preventDefault()
              if (code && !confirm.isPending) confirm.mutate(true)
            }}
          >
            <p>将以 {name} 的身份授权这台设备。只批准你刚刚在终端发起的申请，请勿使用他人发来的代码。</p>
            <label htmlFor="device-code">终端中的授权码</label>
            <input
              className="field"
              id="device-code"
              placeholder="BKTM-QRWX"
              autoComplete="one-time-code"
              value={code}
              onChange={(e) => setCode(e.target.value.toUpperCase().trim())}
              required
            />
            {confirm.error && !signedOut(confirm.error) && <p role="alert">{errorMessage(confirm.error)}</p>}
            <div className="actions">
              <Button disabled={!code || confirm.isPending} onClick={() => confirm.mutate(false)}>
                拒绝
              </Button>
              <Button type="submit" className="primary" disabled={!code || confirm.isPending}>
                确认授权
              </Button>
            </div>
          </form>
        )}
      </main>
    </div>
  )
}
