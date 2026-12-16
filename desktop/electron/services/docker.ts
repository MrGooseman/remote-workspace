import { spawn } from 'node:child_process'
import crypto from 'node:crypto'
import fs from 'node:fs'
import net from 'node:net'
import path from 'node:path'
import { logger } from '../utils/logger'
import type { DesktopSettings } from './settings'

export interface DockerCheck {
  installed: boolean
  engine: boolean
  compose: boolean
  dockerVersion: string
  composeVersion: string
  bin: string
  error?: string
}

export interface EnvCheck {
  exists: boolean
  missing: string[]
  templateExists: boolean
  secretsStatus: Record<string, 'ok' | 'missing' | 'placeholder'>
}

export interface ContainerInfo {
  name: string
  service: string
  state: string
  status: string
  health: string
  ports: string
}

export interface ServiceStatus {
  state: 'stopped' | 'running' | 'starting' | 'error' | 'unknown'
  containers: ContainerInfo[]
  docker: DockerCheck
  checkedAt: string
  error?: string
  /** Services are reachable but managed outside of Docker Compose. */
  external?: boolean
}

const REQUIRED_ENV_KEYS = [
  'ADMIN_PASSWORD', 'SESSION_SECRET', 'VNC_SECRET_KEY', 'GUAC_TOKEN_KEY', 'GUAC_INTERNAL_TOKEN',
]

const KNOWN_SERVICES = ['backend', 'db', 'guacd', 'guac-proxy', 'frontend', 'nginx'] as const

function runAsync(bin: string, args: string[], cwd?: string, timeout = 15000): Promise<{ code: number; stdout: string; stderr: string }> {
  return new Promise((resolve) => {
    let stdout = ''
    let stderr = ''
    let finished = false
    const finish = (code: number) => {
      if (finished) return
      finished = true
      clearTimeout(timer)
      resolve({ code, stdout, stderr })
    }
    let child: ReturnType<typeof spawn>
    try {
      child = spawn(bin, args, { cwd, windowsHide: true, shell: false })
    } catch {
      resolve({ code: -1, stdout: '', stderr: '' })
      return
    }
    const timer = setTimeout(() => { try { child.kill() } catch { /* noop */ } finish(-1) }, timeout)
    child.stdout?.on('data', (buf: Buffer) => { stdout += buf.toString('utf8') })
    child.stderr?.on('data', (buf: Buffer) => { stderr += buf.toString('utf8') })
    child.on('error', () => finish(-1))
    child.on('close', (code) => finish(code ?? -1))
  })
}

function candidateDockerPaths(): string[] {
  const paths = ['docker']
  const pf = process.env['ProgramFiles'] || 'C:\\Program Files'
  paths.push(path.join(pf, 'Docker', 'Docker', 'resources', 'bin', 'docker.exe'))
  paths.push(path.join(pf, 'Docker', 'Docker', 'resources', 'bin', 'docker.cmd'))
  return paths
}

let cachedDockerBin: string | null = null

async function resolveDocker(force = false): Promise<string | null> {
  if (cachedDockerBin && !force) return cachedDockerBin
  for (const candidate of candidateDockerPaths()) {
    const r = await runAsync(candidate, ['--version'], undefined, 8000)
    if (r.code === 0 && /docker version/i.test(r.stdout)) {
      cachedDockerBin = candidate
      return candidate
    }
  }
  cachedDockerBin = null
  return null
}

const DOCKER_CHECK_TTL_MS = 30000
let dockerCheckCache: { at: number; promise: Promise<DockerCheck> } | null = null

export async function checkDocker(force = false): Promise<DockerCheck> {
  if (!force && dockerCheckCache && Date.now() - dockerCheckCache.at < DOCKER_CHECK_TTL_MS) {
    return dockerCheckCache.promise
  }
  const promise = (async (): Promise<DockerCheck> => {
    const bin = await resolveDocker(force)
    if (!bin) {
      return {
        installed: false, engine: false, compose: false,
        dockerVersion: '', composeVersion: '', bin: '',
        error: 'Для работы Remote Workspace необходимо установить Docker Desktop',
      }
    }
    const [version, compose, info] = await Promise.all([
      runAsync(bin, ['--version'], undefined, 8000),
      runAsync(bin, ['compose', 'version'], undefined, 10000),
      runAsync(bin, ['info', '--format', '{{.ServerVersion}}'], undefined, 12000),
    ])

    return {
      installed: true,
      engine: info.code === 0 && info.stdout.trim().length > 0,
      compose: compose.code === 0 && /docker compose version/i.test(compose.stdout),
      dockerVersion: version.stdout.trim(),
      composeVersion: compose.stdout.split('\n')[0].trim(),
      bin,
      error: info.code !== 0 ? 'Docker Engine не запущен' : undefined,
    }
  })()
  dockerCheckCache = { at: Date.now(), promise }
  try {
    return await promise
  } catch (err) {
    dockerCheckCache = null
    throw err
  }
}

export function checkProject(projectPath: string): { exists: boolean; composeExists: boolean; envExists: boolean; composeFile: string; error?: string } {
  const composeFile = path.join(projectPath, 'docker-compose.yml')
  if (!projectPath || !fs.existsSync(projectPath)) return { exists: false, composeExists: false, envExists: false, composeFile, error: 'Папка проекта не найдена' }
  if (!fs.existsSync(composeFile)) return { exists: true, composeExists: false, envExists: false, composeFile, error: 'docker-compose.yml не найден' }
  return { exists: true, composeExists: true, envExists: fs.existsSync(path.join(projectPath, '.env')), composeFile }
}

export function checkEnv(projectPath: string): EnvCheck {
  const envPath = path.join(projectPath, '.env')
  const templatePath = path.join(projectPath, '.env.example')
  const missing: string[] = []
  const secretsStatus: EnvCheck['secretsStatus'] = {}

  let content = ''
  if (fs.existsSync(envPath)) {
    try { content = fs.readFileSync(envPath, 'utf8') } catch { content = '' }
  } else {
    missing.push(...REQUIRED_ENV_KEYS)
  }
  const lines = content.split(/\r?\n/)
  const get = (key: string): string | undefined => {
    const line = lines.find(l => l.trim().startsWith(key + '='))
    return line ? line.slice(line.indexOf('=') + 1).trim() : undefined
  }
  for (const key of REQUIRED_ENV_KEYS) {
    const value = get(key)
    if (!value) { missing.push(key); secretsStatus[key] = 'missing' }
    else if (/^CHANGE_ME/i.test(value)) { missing.push(key); secretsStatus[key] = 'placeholder' }
    else secretsStatus[key] = 'ok'
  }
  return {
    exists: fs.existsSync(envPath),
    missing: Array.from(new Set(missing)),
    templateExists: fs.existsSync(templatePath),
    secretsStatus,
  }
}

/** Generate a fresh .env from the project template. Only key NAMES are returned. */
export function generateEnv(projectPath: string): { created: boolean; generated: string[]; error?: string } {
  const templatePath = path.join(projectPath, '.env.example')
  const envPath = path.join(projectPath, '.env')
  if (!fs.existsSync(templatePath)) return { created: false, generated: [], error: 'Не найден .env.example' }

  const random = (bytes: number) => crypto.randomBytes(bytes).toString('base64url')
  const replacements: Record<string, string> = {
    ADMIN_PASSWORD: 'Rw' + random(12) + '!a',
    SESSION_SECRET: random(48),
    VNC_SECRET_KEY: crypto.randomBytes(32).toString('base64'),
    GUAC_TOKEN_KEY: crypto.randomBytes(16).toString('hex'), // exactly 32 ASCII chars
    GUAC_INTERNAL_TOKEN: random(32),
    POSTGRES_PASSWORD: random(24),
    CORS_ORIGINS: 'http://localhost,http://127.0.0.1',
  }
  const generated: string[] = []

  let content = fs.readFileSync(templatePath, 'utf8')
  content = content.split(/\r?\n/).map(line => {
    const match = line.match(/^([A-Z0-9_]+)=/)
    if (!match) return line
    const key = match[1]
    if (replacements[key]) {
      generated.push(key)
      return `${key}=${replacements[key]}`
    }
    return line
  }).join('\n')

  try {
    fs.writeFileSync(envPath, content, { encoding: 'utf8', mode: 0o600 })
    try { fs.chmodSync(envPath, 0o600) } catch { /* Windows ignores POSIX mode */ }
    logger.info('env', 'created .env from template; generated keys: ' + generated.join(', '))
    return { created: true, generated }
  } catch (err) {
    return { created: false, generated: [], error: String(err) }
  }
}

export async function checkPorts(ports: number[]): Promise<Record<string, boolean>> {
  const allowed = ports.filter(p => Number.isInteger(p) && p > 0 && p < 65536).slice(0, 20)
  const result: Record<string, boolean> = {}
  await Promise.all(allowed.map(port => new Promise<void>((resolve) => {
    const server = net.createServer()
    let done = false
    const finish = (used: boolean) => {
      if (done) return
      done = true
      result[String(port)] = used
      resolve()
    }
    server.once('error', () => finish(true))
    try {
      server.listen(port, '127.0.0.1', () => server.close(() => finish(false)))
    } catch { finish(true) }
  })))
  return result
}

async function composeArgs(settings: DesktopSettings, extra: string[]): Promise<{ bin: string; args: string[]; cwd: string }> {
  const project = checkProject(settings.projectPath)
  if (!project.composeExists) throw new Error(project.error || 'Конфигурация Compose недоступна')
  const bin = await resolveDocker()
  if (!bin) throw new Error('Для работы Remote Workspace необходимо установить Docker Desktop')
  return {
    bin,
    args: ['compose', '-f', project.composeFile, '--project-directory', settings.projectPath, ...extra],
    cwd: settings.projectPath,
  }
}

function parseContainers(stdout: string): ContainerInfo[] {
  const text = stdout.trim()
  if (!text) return []
  const rows: any[] = []
  try {
    const parsed = JSON.parse(text)
    if (Array.isArray(parsed)) rows.push(...parsed)
    else rows.push(parsed)
  } catch {
    for (const line of text.split(/\r?\n/)) {
      try { rows.push(JSON.parse(line)) } catch { /* skip non-json line */ }
    }
  }
  return rows.filter(r => r && typeof r === 'object').map(r => ({
    name: String(r.Name || r.name || ''),
    service: String(r.Service || r.service || ''),
    state: String(r.State || r.state || ''),
    status: String(r.Status || r.status || ''),
    health: String(r.Health || r.health || ''),
    ports: String(r.Ports || r.publishers ? JSON.stringify(r.Ports || r.publishers) : ''),
  }))
}

export async function getStatus(settings: DesktopSettings): Promise<ServiceStatus> {
  const docker = await checkDocker()
  if (!docker.installed || !docker.engine) {
    // Local development / already-running stack: if the service responds,
    // report it as running in "external" mode instead of showing a false error.
    const [service, backend] = await Promise.all([
      checkHttp(settings.serviceUrl, 2500),
      checkHttp(settings.backendUrl, 2500),
    ])
    if (service.ok || backend.ok) {
      return {
        state: 'running', containers: [], docker, checkedAt: new Date().toISOString(), external: true,
      }
    }
    return { state: 'error', containers: [], docker, checkedAt: new Date().toISOString(), error: docker.error }
  }
  try {
    const { bin, args, cwd } = await composeArgs(settings, ['ps', '-a', '--format', 'json'])
    const r = await runAsync(bin, args, cwd, 20000)
    if (r.code !== 0) throw new Error(r.stderr.trim() || 'Не удалось получить статус контейнеров')
    const containers = parseContainers(r.stdout)
    const running = containers.filter(c => /running|up/i.test(c.state))
    const state = running.length === containers.length && containers.length > 0 ? 'running' : running.length > 0 ? 'starting' : 'stopped'
    return { state, containers, docker, checkedAt: new Date().toISOString() }
  } catch (err) {
    return { state: 'error', containers: [], docker, checkedAt: new Date().toISOString(), error: String(err) }
  }
}

/** Run an allowed compose operation and stream sanitized output. */
export function runOperation(
  settings: DesktopSettings,
  operation: 'start' | 'stop' | 'restart',
  onChunk: (line: string) => void,
): Promise<{ ok: boolean; output: string; error?: string }> {
  return new Promise((resolve) => {
    const actions: Record<string, string[][]> = {
      start: [['up', '-d', '--build']],
      stop: [['stop']],
      restart: [['stop'], ['up', '-d']],
    }
    const sequence = actions[operation]
    if (!sequence) return resolve({ ok: false, output: '', error: 'Недопустимая операция' })

    void (async () => {
    const docker = await checkDocker(true)
    if (!docker.installed) return resolve({ ok: false, output: '', error: 'Для работы Remote Workspace необходимо установить Docker Desktop' })
    if (!docker.engine) return resolve({ ok: false, output: '', error: 'Docker Engine не запущен' })

    let compose: { bin: string; args: string[]; cwd: string }
    try { compose = await composeArgs(settings, []) }
    catch (err) { return resolve({ ok: false, output: '', error: String(err) }) }

    let allOutput = ''
    const runNext = (index: number) => {
      if (index >= sequence.length) return resolve({ ok: true, output: allOutput })
      const args = ['compose', '-f', path.join(settings.projectPath, 'docker-compose.yml'),
        '--project-directory', settings.projectPath, ...sequence[index]]
      const child = spawn(compose.bin, args, { cwd: settings.projectPath, windowsHide: true, shell: false })
      child.stdout.on('data', (buf: Buffer) => {
        const text = buf.toString('utf8')
        allOutput += text
        logger.stream(text)
        onChunk(text)
      })
      child.stderr.on('data', (buf: Buffer) => {
        const text = buf.toString('utf8')
        allOutput += text
        logger.stream(text)
        onChunk(text)
      })
      child.on('error', (err) => resolve({ ok: false, output: allOutput, error: String(err) }))
      child.on('close', (code) => {
        if (code !== 0) return resolve({ ok: false, output: allOutput, error: `Процесс завершился с кодом ${code}` })
        runNext(index + 1)
      })
    }
    runNext(0)
    })()
  })
}

export async function getLogs(settings: DesktopSettings, service: string, tail = 200): Promise<string> {
  const allowed = (KNOWN_SERVICES as readonly string[]).includes(service)
  if (!allowed && service !== 'all') throw new Error('Недопустимая служба')
  const extra = ['logs', '--tail', String(Math.min(Math.max(tail, 10), 1000)), '--no-color']
  if (service !== 'all') extra.push(service)
  const { bin, args, cwd } = await composeArgs(settings, extra)
  const r = await runAsync(bin, args, cwd, 25000)
  const text = (r.stdout || '') + (r.stderr || '')
  if (r.code !== 0 && !text.trim()) throw new Error(text.trim() || 'Не удалось прочитать логи')
  return text
}

export async function checkHttp(url: string, timeoutMs = 4000): Promise<{ ok: boolean; status: number; error?: string }> {
  if (!/^https?:\/\/127\.0\.0\.1(?::\d+)?\/?$/i.test(url) && !/^https?:\/\/localhost(?::\d+)?\/?$/i.test(url)) {
    return { ok: false, status: 0, error: 'Разрешены только локальные адреса' }
  }
  try {
    const controller = new AbortController()
    const timer = setTimeout(() => controller.abort(), timeoutMs)
    const res = await fetch(url.replace(/\/$/, '') + '/health', { signal: controller.signal })
    clearTimeout(timer)
    return { ok: res.ok, status: res.status }
  } catch (err) {
    return { ok: false, status: 0, error: String(err) }
  }
}
