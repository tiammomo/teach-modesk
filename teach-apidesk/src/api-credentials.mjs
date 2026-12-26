import { compile } from './api-model.mjs'

// Resolve the target using the same substitutions as Send. Never serialize
// the URL, headers, request body or environment variables into a profile.
// Custom environment templates recreate their IDs on reload. Their names
// are unique and survive that reload, unlike the in-memory ID.
export function authTarget(spec, environment) {
  try {
    const { url } = compile(
      {
        url: spec.url,
        documentSource: spec.documentSource,
        auth: '无需认证',
        method: 'GET',
        headers: [],
        timeout: 15,
      },
      environment.variables,
    )
    const target = new URL(url)
    // Only accept an unambiguous authority. Browser shorthand and
    // noncanonical numeric addresses can resolve differently in Go.
    const authority = url.split('/')[2]?.split(/[?#]/)[0].toLowerCase()
    const defaultPort = target.protocol === 'https:' ? '443' : '80'
    if (
      /[\\\r\n\t]/.test(url) ||
      (authority !== target.host && (target.port || authority !== target.host + ':' + defaultPort))
    )
      return null
    const id = environment.builtin ? environment.id : 'custom'
    return { origin: target.origin, environment: JSON.stringify([id, environment.name]) }
  } catch {
    return null
  }
}

export function sameTarget(saved, target) {
  return (
    !!saved && !!target && saved.origin === target.origin && saved.environment === target.environment
  )
}

export function authProfile(spec, target) {
  if (!target) return null
  const literal = (value) => typeof value === 'string' && !/[\r\n]|{{[\w.-]+}}/.test(value)
  if (spec.auth === 'Bearer Token' && literal(spec.token) && spec.token.trim()) {
    return { ...target, auth: spec.auth, token: spec.token, user: '', password: '' }
  }
  if (
    spec.auth === 'Basic Auth' &&
    literal(spec.user) &&
    spec.user &&
    !spec.user.includes(':') &&
    literal(spec.password)
  ) {
    return { ...target, auth: spec.auth, user: spec.user, password: spec.password, token: '' }
  }
  return null
}
