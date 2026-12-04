import './plugins/legacy-ui'
import { createApp } from 'vue'
import VueCookies from 'vue-cookies'
import mavonEditor from 'mavon-editor'
import 'mavon-editor/dist/css/index.css'
import { VueQr } from 'vue-qr'
import axios from 'axios'
import qs from 'qs'
import '@fortawesome/fontawesome-free/css/all.min.css'
import './assets/css/theme.css'
import App from './App.vue'
import router from './router'
import store from './store'
import globals from './Global.vue'
import ParticleBackground from './components/ParticleBackground.vue'

axios.defaults.headers['Content-Type'] = 'application/x-www-form-urlencoded;charset=UTF-8'
axios.defaults.timeout = 15000
axios.interceptors.request.use(config => {
  const token = store.state.token
  if (token) config.headers.common.Authorization = token
  if (config.headers['Content-Type'] === 'application/x-www-form-urlencoded;charset=UTF-8') {
    config.data = qs.stringify(config.data, { indices: false })
  }
  return config
})

const app = createApp(App)
app.use(store)
app.use(VueCookies)
app.use(mavonEditor)
app.use(router)
app.component('VueQr', VueQr)
app.component('VueParticles', ParticleBackground)
app.config.globalProperties.$ajax = axios
app.config.globalProperties.globals = globals
app.mount('#app')
