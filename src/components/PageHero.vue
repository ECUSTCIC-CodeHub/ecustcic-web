<template>
  <div class="cic-hero">
    <div class="cic-hero-overlay">
      <span class="cic-hero-tag">{{ tag }}</span>
      <h1>{{ title }}</h1>
      <p v-if="subtitle">{{ subtitle }}</p>
    </div>
  </div>
</template>

<script>
export default {
  name: 'PageHero',
  props: {
    tag: { type: String, required: true },
    title: { type: String, required: true },
    subtitle: { type: String, default: '' }
  }
}
</script>
