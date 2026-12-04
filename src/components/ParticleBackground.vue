<template>
  <div :id="particleId" class="particle-background" aria-hidden="true"></div>
</template>

<script>
import { markRaw } from 'vue'
import { loadParticleEngine } from '@/plugins/particles'

let nextId = 0

export default {
  name: 'ParticleBackground',
  props: {
    color: { type: String, default: '#dedede' },
    particleOpacity: { type: Number, default: 0.7 },
    particlesNumber: { type: Number, default: 80 },
    shapeType: { type: String, default: 'circle' },
    particleSize: { type: Number, default: 4 },
    linesColor: { type: String, default: '#dedede' },
    linesWidth: { type: Number, default: 1 },
    lineLinked: { type: Boolean, default: true },
    lineOpacity: { type: Number, default: 0.4 },
    linesDistance: { type: Number, default: 150 },
    moveSpeed: { type: Number, default: 3 },
    hoverEffect: { type: Boolean, default: true },
    hoverMode: { type: String, default: 'grab' },
    clickEffect: { type: Boolean, default: true },
    clickMode: { type: String, default: 'push' }
  },
  data() {
    return { particleId: 'cic-particles-' + ++nextId, particleContainer: null, disposed: false }
  },
  async mounted() {
    try {
      const engine = await loadParticleEngine()
      if (this.disposed) return
      const container = await engine.load({
        id: this.particleId,
        options: {
          fullScreen: { enable: false },
          fpsLimit: 60,
          detectRetina: true,
          particles: {
            number: { value: this.particlesNumber, density: { enable: true, width: 1000, height: 800 } },
            paint: { color: { value: this.color } },
            shape: { type: this.shapeType },
            opacity: { value: this.particleOpacity },
            size: { value: { min: 0, max: this.particleSize } },
            links: {
              enable: this.lineLinked, color: this.linesColor, width: this.linesWidth,
              opacity: this.lineOpacity, distance: this.linesDistance
            },
            move: { enable: true, speed: this.moveSpeed, outModes: { default: 'out' } }
          },
          interactivity: {
            events: {
              onHover: { enable: this.hoverEffect, mode: this.hoverMode },
              onClick: { enable: this.clickEffect, mode: this.clickMode }
            },
            modes: { grab: { distance: 140 }, push: { quantity: 4 } }
          }
        }
      })
      if (this.disposed) container?.destroy()
      else if (container) this.particleContainer = markRaw(container)
    } catch (error) {
      console.warn('粒子背景加载失败：', error)
    }
  },
  beforeUnmount() {
    this.disposed = true
    this.particleContainer?.destroy()
    this.particleContainer = null
  }
}
</script>

<style scoped>
.particle-background :deep(canvas) {
  display: block;
}
</style>
