import { useCallback, useEffect, useRef } from 'react'
import { useLocation } from 'react-router-dom'
import { post } from '@/services/api'
import { useAuth } from '@/context/AuthContext'

const MAX_LABEL = 240

function safeText(value: string | null | undefined): string {
  return String(value || '').replace(/\s+/g, ' ').trim().slice(0, MAX_LABEL)
}

function elementLabel(el: HTMLElement): string {
  const aria = safeText(el.getAttribute('aria-label'))
  if (aria) return aria
  const title = safeText(el.getAttribute('title'))
  if (title) return title
  if (el instanceof HTMLInputElement) {
    if (el.type === 'password') return safeText(el.getAttribute('name') || 'password field') + ' [secret hidden]'
    return safeText(el.getAttribute('name') || el.getAttribute('placeholder') || el.type || 'input')
  }
  if (el instanceof HTMLSelectElement) return safeText(el.getAttribute('name') || el.getAttribute('aria-label') || 'select')
  if (el instanceof HTMLTextAreaElement) return safeText(el.getAttribute('name') || el.getAttribute('placeholder') || 'textarea') + ' [content hidden]'
  const text = safeText(el.textContent)
  if (text) return text
  return safeText(el.getAttribute('name') || el.getAttribute('id') || el.tagName.toLowerCase())
}

function elementKind(el: HTMLElement): string {
  if (el instanceof HTMLAnchorElement) return 'a'
  if (el instanceof HTMLButtonElement) return 'button'
  if (el instanceof HTMLInputElement) return `input:${el.type || 'text'}`
  if (el instanceof HTMLSelectElement) return 'select'
  if (el instanceof HTMLTextAreaElement) return 'textarea'
  return el.tagName.toLowerCase()
}

function computerIdFor(el: HTMLElement, pathname: string): number | null {
  const explicit = el.closest('[data-computer-id]')?.getAttribute('data-computer-id')
  if (explicit && /^\d+$/.test(explicit)) return Number(explicit)
  const match = pathname.match(/^\/desktop\/(\d+)/)
  if (match) return Number(match[1])
  return null
}

function formName(form: HTMLFormElement | null): string | null {
  if (!form) return null
  return safeText(form.getAttribute('aria-label') || form.getAttribute('name') || form.id || form.action || 'form').slice(0, 128)
}

/** Audit navigation and user interactions; never reads or sends field values. */
export default function ActivityTracker() {
  const location = useLocation()
  const { user } = useAuth()
  const lastPage = useRef('')

  const send = useCallback((action: string, details: Record<string, unknown>) => {
    if (!user) return
    const pathname = window.location.pathname
    void post('/api/activity', {
      action,
      path: pathname,
      title: safeText(document.title),
      ...details,
      computer_id: details.computer_id ?? computerIdFor((details.element_el as HTMLElement | undefined) || document.body, pathname),
    }).catch(() => { /* UI must not fail because audit transport is unavailable */ })
  }, [user])

  useEffect(() => {
    if (!user) return
    const pageKey = location.pathname + location.search
    if (lastPage.current === pageKey) return
    lastPage.current = pageKey
    const path = location.pathname
    send('page.view', {
      path,
      label: safeText(document.title) || path,
      computer_id: (() => {
        const match = path.match(/^\/desktop\/(\d+)/)
        return match ? Number(match[1]) : null
      })(),
    })
  }, [location.pathname, location.search, send, user])

  useEffect(() => {
    if (!user) return

    const onClick = (event: MouseEvent) => {
      const target = event.target
      if (!(target instanceof Element)) return
      const clickable = target.closest('button,a,[role="button"],input[type="button"],input[type="submit"],select,summary') as HTMLElement | null
      if (!clickable) return
      // Password and text inputs are not click-tracked; no field values are read.
      if (clickable instanceof HTMLInputElement && !['button', 'submit'].includes(clickable.type)) return
      send('ui.click', {
        element: elementKind(clickable),
        label: elementLabel(clickable),
        computer_id: computerIdFor(clickable, window.location.pathname),
      })
    }

    const onSubmit = (event: SubmitEvent) => {
      const form = event.target instanceof HTMLFormElement ? event.target : null
      send('form.submit', {
        element: 'form',
        label: formName(form),
        form_id: formName(form),
        computer_id: form ? computerIdFor(form, window.location.pathname) : null,
      })
    }

    document.addEventListener('click', onClick, true)
    document.addEventListener('submit', onSubmit, true)
    return () => {
      document.removeEventListener('click', onClick, true)
      document.removeEventListener('submit', onSubmit, true)
    }
  }, [send, user])

  return null
}
