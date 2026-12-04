<template>
  <div class="loading">
    <div
      class="modal"
      id="LoadingModal"
      tabindex="-1"
      role="dialog"
      data-backdrop="static"
      data-keyboard="false"
      aria-hidden="true"
      :style="style"
    >
      <div class="modal-dialog modal-dialog-centered" role="document">
        <div class="w-100">
          <div v-if="spinner" class="sk-spinner" :class="spinnerClasses" :style="spinnerStyle" aria-hidden="true">
            <div v-for="index in spinner.count" :key="index"></div>
          </div>
          <h3>Loading...</h3>
        </div>
      </div>
    </div>
  </div>
</template>

<style scoped>
@import "loaders.css/loaders.min.css";
@import "../assets/css/spinkit/base.css";
@import "../assets/css/spinkit/fade-in.css";

@import "../assets/css/spinkit/rotating-plane.css";
@import "../assets/css/spinkit/double-bounce.css";
@import "../assets/css/spinkit/wave.css";
@import "../assets/css/spinkit/wandering-cubes.css";
@import "../assets/css/spinkit/pulse.css";
@import "../assets/css/spinkit/chasing-dots.css";
@import "../assets/css/spinkit/three-bounce.css";
@import "../assets/css/spinkit/circle.css";
@import "../assets/css/spinkit/cube-grid.css";
@import "../assets/css/spinkit/fading-circle.css";
@import "../assets/css/spinkit/folding-cube.css";
@import "../assets/css/spinkit/wordpress.css";

@import "../assets/css/spinkit/loaders-css.css";

@import "../assets/css/spinkit/circle-solid-spin.css";
@import "../assets/css/spinkit/dual-ring.css";
@import "../assets/css/spinkit/ellipsis.css";
@import "../assets/css/spinkit/facebook.css";
@import "../assets/css/spinkit/grid.css";
@import "../assets/css/spinkit/heart.css";
@import "../assets/css/spinkit/hourglass.css";
@import "../assets/css/spinkit/ring.css";
@import "../assets/css/spinkit/ripple.css";
@import "../assets/css/spinkit/roller.css";

@import "../assets/css/spinkit/clock.css";
@import "../assets/css/spinkit/hydrogen.css";
@import "../assets/css/spinkit/loadbar.css";
@import "../assets/css/spinkit/circle-fade.css";
@import "../assets/css/spinkit/moon.css";
</style>

<script>
const spinners = {
  'circle': ['sk-circle', 12],
  'cube-grid': ['sk-cube-grid', 9],
  'wave': ['sk-wave', 5],
  'folding-cube': ['sk-folding-cube', 4],
  'three-bounce': ['sk-three-bounce', 3],
  'double-bounce': ['sk-double-bounce', 2],
  'wandering-cubes': ['sk-wandering-cubes', 2],
  'chasing-dots': ['sk-chasing-dots', 2],
  'rotating-plane': ['sk-rotating-plane', 1],
  'pulse': ['sk-pulse', 1],
  'wordpress': ['sk-wordpress', 1],
  'fading-circle': ['sk-fading-circle', 12],
  'square-spin': ['square-spin', 1],
  'ball-grid-beat': ['ball-grid-beat', 9],
  'ball-grid-pulse': ['ball-grid-pulse', 9],
  'line-spin-fade-loader': ['line-spin-fade-loader', 8],
  'ball-spin-fade-loader': ['ball-spin-fade-loader', 8],
  'ball-pulse-rise': ['ball-pulse-rise', 5],
  'line-scale': ['line-scale', 5],
  'line-scale-pulse-out': ['line-scale-pulse-out', 5],
  'line-scale-pulse-out-rapid': ['line-scale-pulse-out-rapid', 5],
  'pacman': ['pacman', 5],
  'line-scale-party': ['line-scale-party', 4],
  'ball-triangle-path': ['ball-triangle-path', 3],
  'ball-scale-multiple': ['ball-scale-multiple', 3],
  'ball-scale-ripple-multiple': ['ball-scale-ripple-multiple', 3],
  'ball-pulse-sync': ['ball-pulse-sync', 3],
  'ball-pulse': ['ball-pulse', 3],
  'ball-beat': ['ball-beat', 3],
  'ball-zig-zag': ['ball-zig-zag', 2],
  'ball-zig-zag-deflect': ['ball-zig-zag-deflect', 2],
  'ball-clip-rotate-pulse': ['ball-clip-rotate-pulse', 2],
  'ball-clip-rotate-multiple': ['ball-clip-rotate-multiple', 2],
  'ball-clip-rotate': ['ball-clip-rotate', 1],
  'ball-scale-ripple': ['ball-scale-ripple', 1],
  'triangle-skew-spin': ['triangle-skew-spin', 1],
  'circle-solid-spin': ['sk-circle-solid-spin', 1],
  'dual-ring': ['sk-dual-ring', 0],
  'facebook': ['sk-facebook', 3],
  'heart': ['sk-heart', 1],
  'ring': ['sk-ring', 4],
  'roller': ['sk-roller', 8],
  'ellipsis': ['sk-ellipsis', 4],
  'grid': ['sk-grid', 9],
  'hourglass': ['sk-hourglass', 0],
  'ripple': ['sk-ripple', 2],
  'loadbar': ['sk-loadbar', 0],
  'hydrogen': ['sk-hydrogen', 0],
  'clock': ['sk-clock', 0],
  'circle-fade': ['sk-circle-fade', 0],
  'moon': ['sk-moon', 1]
};
export default {
  name: "Loading",
  props: {
    type: {
      type: String,
      required: false,
      default: "three-bounce"
    },
    color: {
      type: String,
      required: false,
      default: "#f8f9fa"
    },
    fadeIn: {
      type: String,
      required: false,
      default: "quarter"
    },
    height: {
      type: String,
      required: false,
      default: "50"
    }
  },
  computed: {
    spinner() {
      const spec = spinners[this.type];
      return Array.isArray(spec) ? { className: spec[0], count: spec[1] } : null;
    },
    spinnerClasses() {
      return [this.spinner && this.spinner.className, {
        'sk-fade-in': this.fadeIn === 'full',
        'sk-fade-in-half-second': this.fadeIn === 'half',
        'sk-fade-in-quarter-second': this.fadeIn === 'quarter'
      }];
    },
    spinnerStyle() {
      return { color: this.color, height: this.height === '' ? undefined : this.height + 'px' };
    },
    style() {
      let color = this.color !== "" ? "color: " + this.color + ";" : "";
      return color;
    }
  }
};
</script>