import { calculateLayout } from './layout'
import type { LayoutInput, LayoutReply } from './layoutTypes'

self.onmessage = (event: MessageEvent<LayoutInput>) => {
  let reply: LayoutReply
  try {
    reply = { positions: calculateLayout(event.data) }
  } catch (error) {
    reply = { error: error instanceof Error ? error.message : '布局计算失败' }
  }
  self.postMessage(reply)
}
