// The shared base comes before the styles of any component.
import './ui/styles.css'
import './app.css'
import { QueryClientProvider, useQuery } from '@tanstack/react-query'
import { useState } from 'react'
import { createRoot } from 'react-dom/client'
import { Brand } from './Brand.tsx'
import { Connect } from './Connect.tsx'
import { errorMessage, identity, queries, signedOut } from './client.ts'
import { Recent } from './Recent.tsx'
import { SignIn } from './SignIn.tsx'
import { UIProvider } from './ui/index.tsx'
import { id, useDelivery } from './useDelivery.ts'
import { Workspace } from './Workspace.tsx'

function DeliveryPage({ onRemoved }: { onRemoved: () => void }) {
  const { view, visit, setVisit, error, moved } = useDelivery()
  if (view)
    return (
      <Workspace
        onRemoved={onRemoved}
        key={view.ref}
        view={view}
        visit={visit}
        setVisit={setVisit}
        moved={moved}
      />
    )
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
  const [home, setHome] = useState(!id)
  const me = useQuery(identity)
  const locked = signedOut(me.error)
  if (!me.data && !locked) return me.error && <p className="empty">{errorMessage(me.error)}</p>
  return (
    <>
      {/* A session that ends must not take a half-written note with it. */}
      {me.data && (
        <div className="session" key={me.data.name} inert={locked}>
          {location.pathname === '/connect' && me.data.shared ? (
            <Connect name={me.data.name} />
          ) : !home ? (
            <DeliveryPage
              onRemoved={() => {
                history.replaceState(null, '', '/')
                setHome(true)
              }}
            />
          ) : (
            <Recent />
          )}
        </div>
      )}
      {locked && <SignIn error={me.error} />}
    </>
  )
}

// Escape can make a mouse-focused control match :focus-visible without moving focus.
window.addEventListener(
  'keydown',
  ({ key }) => {
    const navigating = key === 'Tab' || key.startsWith('Arrow')
    if (navigating || key === 'Escape') document.documentElement.toggleAttribute('data-navigating', navigating)
  },
  true,
)
window.addEventListener('pointerdown', () => document.documentElement.removeAttribute('data-navigating'), true)

createRoot(document.getElementById('app')!).render(
  <QueryClientProvider client={queries}>
    <UIProvider>
      <App />
    </UIProvider>
  </QueryClientProvider>,
)
