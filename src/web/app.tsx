// The shared base comes before the styles of any component.
import './ui/styles.css'
import './app.css'
import { QueryClientProvider, useQuery } from '@tanstack/react-query'
import { createRoot } from 'react-dom/client'
import { Brand } from './Brand.tsx'
import { errorMessage, identity, queries, signedOut } from './client.ts'
import { Recent } from './Recent.tsx'
import { SignIn } from './SignIn.tsx'
import { UIProvider } from './ui/index.tsx'
import { id, useDelivery } from './useDelivery.ts'
import { Workspace } from './Workspace.tsx'

function DeliveryPage() {
  const { view, original, error } = useDelivery()
  if (view) return <Workspace view={view} original={original} />
  if (error)
    return (
      <main className="recent">
        <Brand />
        <h1>无法打开这次交付</h1>
        <p role="alert">{errorMessage(error)}</p>
      </main>
    )
  // The same frame as the loaded window, so nothing jumps when the content arrives.
  return (
    <div className="app">
      <main className="body">
        <p className="empty waiting">加载中…</p>
      </main>
    </div>
  )
}

function App() {
  const me = useQuery(identity)
  const locked = signedOut(me.error)
  if (!me.data && !locked) return me.error && <p className="empty">{errorMessage(me.error)}</p>
  return (
    <>
      {/* A session that ends must not take a half-written note with it. */}
      {me.data && <div inert={locked}>{id ? <DeliveryPage /> : <Recent />}</div>}
      {locked && <SignIn />}
    </>
  )
}

// A session can end while a window stays open.
queries.getQueryCache().subscribe(({ query }) => {
  if (query.queryKey[0] !== identity.queryKey[0] && signedOut(query.state.error))
    void queries.invalidateQueries({ queryKey: identity.queryKey })
})

createRoot(document.getElementById('app')!).render(
  <QueryClientProvider client={queries}>
    <UIProvider>
      <App />
    </UIProvider>
  </QueryClientProvider>,
)
