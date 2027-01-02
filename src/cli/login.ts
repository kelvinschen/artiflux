import { setTimeout } from 'node:timers/promises'
import { z } from 'zod'
import { serverUrl } from '../app/library.ts'
import { answer } from '../app/remote.ts'
import { Problem, requireValue } from '../core/model.ts'

export async function deviceToken(address: string) {
  const url = serverUrl(address)
  function post(path: string, fields: Record<string, string>) {
    const request = fetch(`${url}/oauth/${path}`, {
      method: 'POST',
      redirect: 'error',
      body: new URLSearchParams({ client_id: 'artiflux', ...fields }),
    })
    return answer(
      url,
      request.then((response) => response.json()),
    )
  }
  const challenge = z
    .object({
      device_code: z.string().min(1),
      user_code: z.string().regex(/^[A-Z]{4}-[A-Z]{4}$/),
      verification_uri: z.literal(`${url}/connect`),
      expires_in: z.int().positive(),
      interval: z.int().positive().default(5),
    })
    .safeParse(await post('device', {}))
  requireValue(challenge.success, 'INVALID_SERVER', 'The server did not return a device code.')
  const device = challenge.data
  const deadline = Date.now() + device.expires_in * 1000
  console.error(`Open ${url}/connect and approve ${device.user_code} within 10 minutes.`)
  let interval = device.interval
  while (Date.now() < deadline) {
    await setTimeout(interval * 1000)
    const result = await post('token', {
      grant_type: 'urn:ietf:params:oauth:grant-type:device_code',
      device_code: device.device_code,
    })
    if (result.access_token) return result.access_token as string
    if (result.error === 'slow_down') interval += 5
    else if (result.error !== 'authorization_pending')
      throw new Problem('UNAUTHORIZED', `Login failed: ${result.error}.`)
  }
  throw new Problem('UNAUTHORIZED', 'Device code expired. Run artiflux login again.')
}
