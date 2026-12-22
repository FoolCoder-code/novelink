import { SimHost, type ToSim } from './simHost'

const host = new SimHost((message) => self.postMessage(message, { transfer: [message.at.buffer] }))
self.onmessage = (event: MessageEvent<ToSim>) => host.receive(event.data)
