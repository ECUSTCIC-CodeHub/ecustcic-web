let enginePromise

export function loadParticleEngine() {
  if (!enginePromise) {
    enginePromise = Promise.all([
      import('@tsparticles/engine'),
      import('@tsparticles/slim')
    ]).then(async ([{ tsParticles }, { loadSlim }]) => {
      await loadSlim(tsParticles)
      return tsParticles
    }).catch(error => {
      enginePromise = undefined
      throw error
    })
  }
  return enginePromise
}
