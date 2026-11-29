import { CapacitorHttp, registerPlugin, type PluginListenerHandle } from '@capacitor/core'
import type { NaisApi } from '../../../preload/index'
import type {
  GenerationRequest,
  IpcEventMap,
  IpcInvokeMap,
  QueueItem,
  QueueStatus
} from '@shared/types'
import { buildGenerateImagePayload } from '../../../main/nai/payload'
import { ENDPOINTS } from '../../../main/nai/endpoints'
import { preprocessRequest } from '../../../main/fragments/request'
import { parseSubscriptionResponse, type NaiSubscriptionResponse } from '@shared/subscription'
import { applyRandomCharacterPrompt } from '@shared/random-character'
import { browserFragmentSource } from '../browser/browser-workspace'
import { mutateBrowserState, nextBrowserId, readBrowserState } from '../browser/browser-db'
import { configureGateway } from '../browser/install-browser-api'
import { isAndroid, nativeImageUrl, nativeStorage } from './native-storage'
import { searchMobileTags } from './tag-search'
import { readMobileMetadata, readMobileImage } from './png-metadata'
import { prepareMobileInpaint } from './inpaint-request'
import { mobileActions, restoreInProgress } from './operation-state'
import { t } from '../lib/i18n'
import { anlasGuardEnabled, readAnlasGuardSettings } from '@shared/anlas-guard'

interface NativeQueueStatus extends QueueStatus {
  recovered: boolean
  completed: (QueueItem & {
    payloadJson: string
    createdAt: string
    filePath: string
    kind?: string
  })[]
}
interface NativeGeneration {
  status(): Promise<NativeQueueStatus>
  enqueue(options: { jobs: unknown[] }): Promise<{ ids: string[] }>
  resume(): Promise<void>
  cancel(options: { ids: string[] }): Promise<void>
  addListener(
    event: 'changed',
    callback: (status: NativeQueueStatus) => void
  ): Promise<PluginListenerHandle>
}
const generation = registerPlugin<NativeGeneration>('NaisGeneration')

export async function installMobileRuntime(): Promise<void> {
  if (!isAndroid()) return
  const base = window.nais
  const listeners = new Set<(value: QueueStatus) => void>()
  const sceneListeners = new Set<(value: IpcEventMap['scenes:changed']) => void>()
  let sync: Promise<void> = Promise.resolve()
  const reconcile = (status: NativeQueueStatus): Promise<void> => {
    const next = sync.then(async () => {
      const existing = await readBrowserState()
      const known = new Set([
        ...(existing.mobileImportedJobIds ?? []),
        ...existing.images.map((image) => image.mobileJobId)
      ])
      const fresh = status.completed.filter((job) => !known.has(job.id))
      if (
        fresh.length ||
        existing.images.some(
          (image) =>
            image.mobileJobId && !existing.mobileImportedJobIds?.includes(image.mobileJobId)
        )
      ) {
        await mutateBrowserState((state) => {
          const imported = new Set(state.mobileImportedJobIds ?? [])
          for (const image of state.images) if (image.mobileJobId) imported.add(image.mobileJobId)
          for (const job of fresh) {
            if (imported.has(job.id)) continue
            imported.add(job.id)
            const path = nativeImageUrl(job.filePath)
            state.images.unshift({
              id: nextBrowserId(state),
              mobileJobId: job.id,
              filePath: path,
              thumbnail: '',
              base64: '',
              kind: job.request.sceneId == null ? (job.kind ?? 'generated') : 'scene',
              seed: job.request.seed,
              createdAt: job.createdAt,
              payloadJson: job.payloadJson,
              sceneId: job.request.sceneId ?? null,
              favorite: false
            })
            const scene = state.scenes.find((item) => item.id === job.request.sceneId)
            if (scene) {
              scene.imageCount++
              scene.thumbnailPath = path
            }
          }
          state.mobileImportedJobIds = [...imported]
        })
        for (const job of fresh) {
          if (job.request.sceneId == null) continue
          for (const listener of sceneListeners)
            listener({ sceneId: job.request.sceneId, filePath: nativeImageUrl(job.filePath) })
        }
      }
    })
    sync = next.catch(() => undefined)
    return next
  }
  const publicStatus = (status: NativeQueueStatus): QueueStatus => ({
    items: status.items.map((item) => ({
      ...item,
      ...(item.filePath ? { filePath: nativeImageUrl(item.filePath) } : {})
    })),
    running: status.running,
    delayMs: status.delayMs
  })
  await reconcile(await generation.status())
  await generation.addListener('changed', (status) => {
    void reconcile(status)
      .then(() => {
        for (const listener of listeners) listener(publicStatus(status))
        window.dispatchEvent(new CustomEvent('nais:mobile-queue', { detail: status }))
      })
      .catch(() => {
        window.dispatchEvent(new Event('nais:mobile-storage-error'))
      })
  })

  configureGateway(async (route, data) => {
    if (route === 'tags') return searchMobileTags(data as IpcInvokeMap['tags:search']['req'])
    const body = data as { token?: string }
    if (route === 'balance' || route === 'verify-token') {
      const response = await CapacitorHttp.get({
        url: ENDPOINTS.subscription,
        headers: { Authorization: `Bearer ${body.token ?? ''}` },
        connectTimeout: 30000,
        readTimeout: 30000,
        disableRedirects: true,
        responseType: 'json'
      })
      if (response.status === 401 && route === 'verify-token')
        return { valid: false, error: 'Invalid API token' }
      if (response.status < 200 || response.status >= 300)
        throw new Error(`Account API returned HTTP ${response.status}`)
      const subscription = parseSubscriptionResponse(response.data as NaiSubscriptionResponse)
      return route === 'verify-token'
        ? { valid: true, subscription }
        : {
            anlas: subscription.anlasFixed + subscription.anlasPurchased,
            tier: subscription.tier,
            ...(subscription.usage ? { usage: subscription.usage } : {})
          }
    }
    // These paths must be implemented locally, never routed to a nonexistent PC gateway.
    throw new Error(`Android operation is not yet available: ${route}`)
  })

  async function dispatch(channel: keyof IpcInvokeMap, request: unknown): Promise<unknown> {
    if (channel === 'images:readForSource') {
      const { filePath } = request as IpcInvokeMap['images:readForSource']['req']
      try {
        const bytes = await readMobileImage(filePath)
        const bitmap = await createImageBitmap(new Blob([new Uint8Array(bytes).buffer]))
        try {
          if (bitmap.width * bitmap.height > 32 * 1024 * 1024)
            throw new Error('Image dimensions exceed supported size')
          const canvas = new OffscreenCanvas(bitmap.width, bitmap.height)
          const context = canvas.getContext('2d')
          if (!context) throw new Error('Cannot open image for mask editing')
          context.drawImage(bitmap, 0, 0)
          const blob = await canvas.convertToBlob({ type: 'image/png' })
          const data = new Uint8Array(await blob.arrayBuffer())
          let binary = ''
          for (let i = 0; i < data.length; i += 8192)
            binary += String.fromCharCode(...data.subarray(i, i + 8192))
          return { base64: btoa(binary), width: bitmap.width, height: bitmap.height }
        } finally {
          bitmap.close()
        }
      } catch (error) {
        return { error: error instanceof Error ? error.message : String(error) }
      }
    }
    if (channel === 'images:saveAs') {
      const { filePath } = request as IpcInvokeMap['images:saveAs']['req']
      const bytes = await readMobileImage(filePath)
      const png = bytes[0] === 137 && bytes[1] === 80
      const jpg = bytes[0] === 255 && bytes[1] === 216
      const webp =
        new TextDecoder().decode(bytes.subarray(0, 4)) === 'RIFF' &&
        new TextDecoder().decode(bytes.subarray(8, 12)) === 'WEBP'
      if (!png && !jpg && !webp) throw new Error('Unsupported image type')
      const target = await nativeStorage.chooseFolder({ key: 'export' })
      if (target.cancelled || !target.uri) return { saved: false }
      let binary = ''
      for (let i = 0; i < bytes.length; i += 8192)
        binary += String.fromCharCode(...bytes.subarray(i, i + 8192))
      const extension = png ? 'png' : jpg ? 'jpg' : 'webp'
      await nativeStorage.writeImage({
        uri: target.uri,
        name: `nais3-${Date.now()}.${extension}`,
        base64: btoa(binary),
        mime: png ? 'image/png' : jpg ? 'image/jpeg' : 'image/webp'
      })
      return { saved: true }
    }
    if (channel === 'images:readMetadata') {
      const input = request as IpcInvokeMap['images:readMetadata']['req']
      try {
        const meta = input.filePath ? await readMobileMetadata(input.filePath) : null
        if (meta) return { meta }
      } catch {
        /* Generated images can still use the durable payload record. */
      }
      return base.invoke(channel, input)
    }
    if (channel === 'app:version') return { version: '1.9-android-development' }
    if (channel === 'db:status') return { version: 1, path: 'Android private workspace' }
    if (channel === 'queue:status') {
      const status = await generation.status()
      await reconcile(status)
      return publicStatus(status)
    }
    if (channel === 'queue:cancel') return generation.cancel(request as { ids: string[] })
    if (channel === 'queue:enqueue') {
      const current = await generation.status()
      if (current.recovered && !current.running) {
        const ids = current.items
          .filter((item) => item.state === 'pending' || item.state === 'failed')
          .map((item) => item.id)
        await generation.resume()
        return { ids }
      }
      const input = request as IpcInvokeMap['queue:enqueue']['req']
      const state = await readBrowserState()
      const account = state.accounts.find((item) => item.id === state.activeAccountId)
      if (!account) return { ids: [], blocked: '먼저 설정에서 NovelAI 계정을 연결해 주세요.' }
      const folders = await nativeStorage.getFolders()
      const destinationUri = input.request.sceneId == null ? folders.main : folders.scene
      if (!destinationUri) return { ids: [], blocked: '먼저 설정에서 저장 폴더를 선택해 주세요.' }
      if (
        state.vibes.some((item) => item.enabled) ||
        state.charRefs.some((item) => item.enabled) ||
        (input.request.source && !input.request.source.maskBase64)
      ) {
        return { ids: [], blocked: '모바일 레퍼런스·이미지 입력 처리가 아직 연결되지 않았습니다.' }
      }
      const count = Math.floor(input.count)
      if (!Number.isSafeInteger(count) || count < 1 || count > 1000)
        throw new Error('Invalid generation batch size')
      if (
        input.request.source &&
        anlasGuardEnabled(readAnlasGuardSettings((key) => state.settings[key]))
      )
        return {
          ids: [],
          blocked:
            '모바일 인페인트는 사용량 보호 설정을 아직 처리하지 못하므로 이 요청을 보내지 않았습니다.'
        }
      const sourceRequest = input.request.source
        ? await prepareMobileInpaint(input.request, (options) =>
            nativeStorage.prepareInpaint(options)
          )
        : input.request
      if (restoreInProgress()) return { ids: [], blocked: t('mobile.waitForRestore') }
      const jobs = Array.from({ length: count }, (_, index) => {
        const request: GenerationRequest = applyRandomCharacterPrompt(
          { ...sourceRequest, seed: (input.request.seed + index) >>> 0 },
          input.randomCharacterPrompts ?? []
        )
        const prepared = preprocessRequest(request, browserFragmentSource(state))
        return {
          id: crypto.randomUUID(),
          request,
          token: account.token,
          destinationUri,
          delayMs: Number(state.settings.gen_delay_ms) || 600,
          payload: buildGenerateImagePayload(prepared, {
            transparentBackground: request.transparentBackground,
            i2i: request.source
              ? {
                  imageBase64: request.source.imageBase64,
                  maskBase64: request.source.maskBase64,
                  strength: request.source.strength,
                  noise: request.source.noise,
                  extraNoiseSeed: Math.max(0, request.seed - 1),
                  colorCorrect: false
                }
              : undefined
          })
        }
      })
      return generation.enqueue({ jobs })
    }
    if (channel === 'scenes:enqueueReserved')
      return { ids: [], blocked: '모바일 씬 예약 처리가 아직 연결되지 않았습니다.' }
    return base.invoke(channel, request as never)
  }
  function invoke(channel: keyof IpcInvokeMap, request: unknown): Promise<unknown> {
    if (channel === 'queue:enqueue') {
      if (restoreInProgress())
        return Promise.resolve({ ids: [], blocked: t('mobile.waitForRestore') })
      return mobileActions.run('queue:enqueue', () =>
        dispatch(channel, request).catch((error) => ({
          ids: [],
          blocked: error instanceof Error ? error.message : String(error)
        }))
      )
    }
    if (channel === 'images:saveAs')
      return mobileActions.run('images:saveAs', () => dispatch(channel, request))
    const protectedActions: (keyof IpcInvokeMap)[] = [
      'scenes:create',
      'scenes:duplicate',
      'scenes:delete',
      'scenes:bulkDelete',
      'scenes:deleteNonFavorites',
      'images:delete',
      'scenePresets:create',
      'scenePresets:delete',
      'frags:duplicate',
      'chars:duplicate',
      'chars:create',
      'frags:create',
      'promptPresets:create',
      'promptPresets:duplicate',
      'vibes:duplicate',
      'crefs:duplicate'
    ]
    if (protectedActions.includes(channel))
      return mobileActions.run(`${channel}:${JSON.stringify(request)}`, () =>
        dispatch(channel, request)
      )
    return dispatch(channel, request)
  }
  window.nais = {
    ...base,
    invoke: invoke as NaisApi['invoke'],
    on<C extends keyof IpcEventMap>(channel: C, listener: (payload: IpcEventMap[C]) => void) {
      if (channel === 'scenes:changed') {
        const wrapped = listener as (payload: IpcEventMap['scenes:changed']) => void
        sceneListeners.add(wrapped)
        const unsubscribe = base.on('scenes:changed', wrapped)
        return () => {
          sceneListeners.delete(wrapped)
          unsubscribe()
        }
      }
      if (channel !== 'queue:changed') return base.on(channel, listener)
      const wrapped = listener as (payload: QueueStatus) => void
      listeners.add(wrapped)
      return () => {
        listeners.delete(wrapped)
      }
    }
  }
}
