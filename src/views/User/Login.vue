<template>
  <div class="container px-5 pt-3 pb-5" id="login">
    <Loading />

    <p v-if="checking" class="login-checking text-center text-muted py-5">正在确认登录状态…</p>

    <template v-else>
    <AnimWords text="Login" :animation="false" />
    <p class="lead text-muted text-center mb-4">
      使用 ECUSTMC 账号登录
    </p>
    <div class="col-md-6 offset-md-3">
      <a class="btn btn-primary btn-lg btn-block skin-login-btn" :href="loginHref">
        <img class="plume-icon" src="@/assets/img/plume.svg" alt="" />
        使用 ECUSTMC 用户中心登录
      </a>
    </div>
    <div class="text-center text-muted small mt-4">
      <a href="https://mcskin.ecustvr.top/" target="_blank" rel="noopener">ECUSTMC 用户中心主页</a>
    </div>
    </template>
    <!-- <div class="row mb-3">
      <div class="col-md-2 offset-md-2">
        <label class="form-control" onselectstart="return false;" for="username">用户名</label>
      </div>
      <div class="col-md-4 offset-md-1">
        <input
          type="text"
          id="username"
          name="username"
          class="form-control"
          placeholder="邮箱"
          @click="disablePopover"
          @blur="check('username')"
          v-model="username"
          v-validate="'required|email'"
          title="登录失败"
          data-toggle="popover"
          datas-placement="right"
          data-content="该用户不存在"
        />
      </div>
      <div class="col-md-3">
        <div
          class="form-control alert-danger"
          role="alert"
          v-show="errors.has('username')"
        >请填写正确的用户名</div>
      </div>
    </div>
    <div class="row mb-3">
      <div class="col-md-2 offset-md-2">
        <label class="form-control" onselectstart="return false;" for="password">密码</label>
      </div>
      <div class="col-md-4 offset-md-1">
        <div class="input-group">
          <input
            type="password"
            id="password"
            name="password"
            class="form-control"
            placeholder="请输入密码"
            @click="disablePopover"
            @blur="check('password')"
            v-model="password"
            v-validate="'required|min:6|max:20'"
            title="登录失败"
            data-toggle="popover"
            datas-placement="right"
            data-content="密码错误"
          />
          <div class="input-group-append bg-white">
            <button
              class="btn btn-outline-primary"
              type="button"
              tabindex="-1"
              @click="showPassword"
            >
              <i class="fa fa-eye-slash fa-fw" id="eye"></i>
            </button>
          </div>
        </div>
      </div>
      <div class="col-md-3">
        <div class="form-control alert-danger" role="alert" v-show="errors.has('password')">请填写正确的密码</div>
      </div>
    </div>
    <div class="row mb-5">
      <div class="col-md-3 offset-md-2 text-left">
        其他登录方式：
        <button class="btn btn-link p-0" style="vertical-align: inherit;" @click="qqLogin">
          [Image]
        </button>
      </div>
      <div class="col-md-4 text-right">
        <router-link to="/user/register" class="btn btn-link p-0 mr-1">还没有账号?</router-link>
        <button class="btn btn-link p-0" @click="formValidate(resendVerifyEmail)">未收到激活邮件?</button>
      </div>
    </div>
    <div class="col-md-6 offset-md-3">
      <button class="btn btn-primary btn-lg btn-block" @click="formValidate(cbfn)">登录</button>
    </div> -->
  </div>
</template>

<style scoped>
.skin-login-btn {
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 0.6rem;
  background: linear-gradient(135deg, var(--accent) 0%, var(--accent-dark) 100%);
  border: none;
}

.skin-login-btn:hover {
  background: linear-gradient(135deg, #2f80c0 0%, #1b5273 100%);
}

.plume-icon {
  width: 24px;
  height: 24px;
  /* SVG 原图为深蓝色渐变，直接放在深蓝渐变按钮上几乎看不见：
     提亮 + 轻微投影拉开与按钮底色的对比 */
  filter: brightness(1.85) saturate(0.85) drop-shadow(0 1px 2px rgba(0, 0, 0, 0.45));
}
/* 让粒子背景撑满剩余视口高度 */
#login {
  min-height: calc(100vh - 190px);
  display: flow-root;
}
</style>

<script>
import Loading from "@/components/Loading.vue";
import AnimWords from "@/components/AnimWords.vue";
import { fetchCurrentUser, loginUrl } from "@/api/adminAuth";

export default {
  components: {
    Loading,
    AnimWords
  },
  data() {
    return {
      // 已登录时不再展示登录按钮，避免"登录完还停在登录页"
      checking: true
    };
  },
  async created() {
    const user = await fetchCurrentUser();
    if (!user) {
      this.checking = false;
      return;
    }
    this.$router.replace(this.landingFor(user));
  },
  methods: {
    // 登录后的落地页：显式 redirect 优先；否则管理员进后台、普通用户进个人信息
    landingFor(user) {
      const redirect = this.$route.query && this.$route.query.redirect;
      if (
        typeof redirect === "string" &&
        redirect.startsWith("/") &&
        !redirect.startsWith("//") &&
        !redirect.startsWith("/user/login")
      ) {
        return redirect;
      }
      return user.isAdmin ? "/admin" : "/user/info";
    }
  },
  computed: {
    // 登录成功后跳回的目标：优先取 ?redirect=，否则回原页面。
    // 用 computed 以响应站内路由跳转带来的 query 变化。
    // 缺省传当前页（登录页）时由服务端按角色改落到后台或个人页。
    loginHref() {
      const redirect = this.$route.query && this.$route.query.redirect;
      return loginUrl(typeof redirect === "string" ? redirect : undefined);
    }
  }
};
</script>
