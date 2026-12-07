<template>
  <div class="repair container px-5 pt-3 pb-5">
    <AnimWords text="故障报修" :animation="false" fontSize="3rem" />
    <form novalidate @submit.prevent="submit">
      <h3 class="mt-3 mb-3">问题</h3>
      <div class="form-group row">
        <div class="col-md-2 offset-md-2">
          <label for="name" class="col-form-label form-control">
            姓名
            <span style="color: red;">*</span>
          </label>
        </div>
        <div class="col-md-5 offset-md-1">
          <input
            type="text"
            id="name"
            name="name"
            class="form-control"
            placeholder="姓名"
            @blur="check('name')"
            v-model="name"
            :class="fieldClass('name')"
            v-bind="ariaAttrs('name')"
            @input="check('name')"
          />
          <div v-if="checked.name && errors.name" id="name-error" class="invalid-feedback" role="alert">{{ errors.name }}</div>
        </div>
      </div>
      <div class="form-group row">
        <div class="col-md-2 offset-md-2">
          <label for="studentNumber" class="col-form-label form-control">
            学工号
            <span style="color: red;">*</span>
          </label>
        </div>
        <div class="col-md-5 offset-md-1">
          <input
            type="text"
            id="studentNumber"
            name="studentNumber"
            class="form-control"
            placeholder="学工号"
            v-model="studentNumber"
            :class="fieldClass('studentNumber')"
            v-bind="ariaAttrs('studentNumber')"
            @input="check('studentNumber')"
            @blur="check('studentNumber')"
            required
            pattern="^(?:[0-9]{8}|[Yy][0-9]{8}|[0-9]{5})$"
          />
          <div v-if="checked.studentNumber && errors.studentNumber" id="studentNumber-error" class="invalid-feedback" role="alert">{{ errors.studentNumber }}</div>
        </div>
      </div>
      <div class="form-group row">
        <div class="col-md-2 offset-md-2">
          <label for="computer" class="col-form-label form-control">电脑型号</label>
        </div>
        <div class="col-md-5 offset-md-1">
          <input
            type="text"
            id="computer"
            name="computer"
            class="form-control"
            placeholder="电脑型号"
            @blur="check('computer')"
            v-model="computer"
            :class="fieldClass('computer')"
            v-bind="ariaAttrs('computer')"
            @input="check('computer')"
          />
          <div v-if="checked.computer && errors.computer" id="computer-error" class="invalid-feedback" role="alert">{{ errors.computer }}</div>
        </div>
      </div>
      <!-- <div class="row">
        <div class="col-md-2 offset-md-2">
          <label for="description" class="col-form-label form-control">描述</label>
        </div>
      </div>-->
      <div class="form-group row">
        <div class="col-md-8 offset-md-2">
          <textarea
            id="description"
            name="description"
            class="form-control"
            placeholder="问题描述"
            rows="3"
            @blur="check('description')"
            v-model="description"
            :class="fieldClass('description')"
            v-bind="ariaAttrs('description')"
            @input="check('description')"
          />
          <div v-if="checked.description && errors.description" id="description-error" class="invalid-feedback" role="alert">{{ errors.description }}</div>
        </div>
      </div>
      <h3 class="mb-3">
        联系方式
        <span style="color: red;">*</span>
      </h3>
      <div class="form-group row">
        <div class="col-md-2 offset-md-2">
          <label for="mobilephone" class="col-form-label form-control">手机号</label>
        </div>
        <div class="col-md-5 offset-md-1">
          <input
            type="text"
            id="mobilephone"
            name="mobilephone"
            class="form-control"
            placeholder="手机号"
            @blur="checkContact"
            v-model="mobilephone"
            :class="fieldClass('mobilephone')"
            v-bind="ariaAttrs('mobilephone')"
            @input="checkContact"
            pattern="^1[0-9]{10}$"
          />
          <div v-if="checked.mobilephone && errors.mobilephone" id="mobilephone-error" class="invalid-feedback" role="alert">{{ errors.mobilephone }}</div>
        </div>
      </div>
      <div class="form-group row mb-5">
        <div class="col-md-2 offset-md-2">
          <label for="qqNumber" class="col-form-label form-control">QQ号</label>
        </div>
        <div class="col-md-5 offset-md-1">
          <input
            type="text"
            id="qqNumber"
            name="qqNumber"
            class="form-control"
            placeholder="QQ号"
            @blur="checkContact"
            v-model="qqNumber"
            :class="fieldClass('qqNumber')"
            v-bind="ariaAttrs('qqNumber')"
            @input="checkContact"
            pattern="^[1-9][0-9]{4,11}$"
          />
          <div v-if="checked.qqNumber && errors.qqNumber" id="qqNumber-error" class="invalid-feedback" role="alert">{{ errors.qqNumber }}</div>
        </div>
      </div>

      <div hidden>
        <label for="website">网站</label>
        <input
          type="text"
          id="website"
          name="website"
          class="form-control"
          v-model="website"
          tabindex="-1"
          autocomplete="off"
          aria-hidden="true"
        />
      </div>

      <div v-if="captcha" class="form-group row captcha-row">
        <div class="col-md-2 offset-md-2">
          <label for="captchaAnswer" class="col-form-label form-control">验证码</label>
        </div>
        <div class="col-md-5 offset-md-1">
          <div class="captcha-head">
            <span class="captcha-question">{{ captcha.question }}</span>
            <button
              type="button"
              class="btn btn-link p-0 captcha-refresh"
              :disabled="captchaLoading"
              @click="refreshCaptcha"
            >换一题</button>
          </div>
          <input
            type="text"
            id="captchaAnswer"
            name="captchaAnswer"
            ref="captchaInput"
            class="form-control"
            placeholder="填写计算结果"
            inputmode="numeric"
            autocomplete="off"
            v-model="captchaAnswer"
          />
          <small class="form-text text-muted">{{ captchaHint }}</small>
        </div>
      </div>

      <div class="row">
        <div class="col-md-6 offset-md-3">
          <button
            type="submit"
            class="btn btn-primary btn-lg btn-block"
            :disabled="submitting"
          >确认提交</button>
        </div>
      </div>
    </form>

    <!-- SuccessModal -->
    <Modal id="SuccessModal" title="提交成功" text="我们会尽快联系你"></Modal>
    <!-- ErrorModal -->
    <Modal id="ErrorModal" title="提交失败" :text="errorText"></Modal>
  </div>
</template>

<style scoped>
.repair {
  background: #dedede;
}
.captcha-row {
  margin-top: -1.5rem;
  margin-bottom: 2rem;
}
.captcha-head {
  display: flex;
  align-items: baseline;
  gap: 0.75rem;
  margin-bottom: 0.35rem;
}
.captcha-question {
  font-weight: 700;
  font-size: 1.15rem;
  letter-spacing: 0.05em;
}
.captcha-refresh {
  font-size: 0.85rem;
}
</style>

<script>
import $ from "jquery";
import Modal from "@/components/Modal.vue";
import AnimWords from "@/components/AnimWords.vue";
import { fieldClass, validateRepairForm } from "@/utils/formValidation.mjs";
import { fetchRepairChallenge, submitRepairOrder } from "@/api/repair";

export default {
  name: "repair",
  components: {
    Modal,
    AnimWords
  },
  data() {
    return {
      name: "",
      studentNumber: "",
      computer: "",
      description: "",
      mobilephone: "",
      qqNumber: "",
      website: "",
      checked: {
        name: false,
        studentNumber: false,
        computer: false,
        description: false,
        mobilephone: false,
        qqNumber: false
      },
      pageActive: false,
      submitting: false,
      captcha: null,
      captchaAnswer: "",
      captchaLoading: false,
      captchaSeq: 0,
      captchaHint: "请在填写验证码后重新提交",

      errorText: "服务似乎暂时不可用呢!"
    };
  },
  computed: {
    errors() {
      return validateRepairForm(this);
    }
  },
  methods: {
    fieldClass(name) {
      return fieldClass(this.errors, this.checked, name);
    },
    ariaAttrs(name) {
      if (!this.checked[name] || !this.errors[name]) return {};
      return { "aria-invalid": "true", "aria-describedby": `${name}-error` };
    },
    check(name) {
      this.checked[name] = true;
    },
    checkContact() {
      this.check("mobilephone");
      this.check("qqNumber");
    },
    checkAll() {
      Object.keys(this.checked).forEach(name => this.check(name));
      return Object.keys(this.errors).length === 0;
    },
    payload() {
      const body = {
        name: this.name,
        studentNumber: this.studentNumber,
        computer: this.computer,
        description: this.description,
        mobilephone: this.mobilephone,
        qqNumber: this.qqNumber,
        website: this.website
      };
      if (this.captcha) {
        body.captchaToken = this.captcha.token;
        body.captchaAnswer = this.captchaAnswer;
      }
      return body;
    },
    reset() {
      this.name = "";
      this.studentNumber = "";
      this.computer = "";
      this.description = "";
      this.mobilephone = "";
      this.qqNumber = "";
      this.website = "";
      this.captcha = null;
      this.captchaAnswer = "";
      this.captchaLoading = false;
      this.captchaSeq += 1;
      this.captchaHint = "请在填写验证码后重新提交";
      Object.keys(this.checked).forEach(name => {
        this.checked[name] = false;
      });
    },
    showError(message) {
      this.errorText = message || "服务似乎暂时不可用呢!";
      $("#ErrorModal").modal("show");
    },
    focusCaptcha() {
      this.$nextTick(() => {
        const input = this.$refs.captchaInput;
        if (input && input.focus) input.focus();
      });
    },
    async refreshCaptcha() {
      if (this.captchaLoading || this.submitting) return false;
      const seq = ++this.captchaSeq;
      this.captchaLoading = true;
      try {
        const data = await fetchRepairChallenge();
        if (!this.pageActive || seq !== this.captchaSeq) return false;
        this.captcha = { token: data.token, question: data.question };
        this.captchaAnswer = "";
        this.focusCaptcha();
        return true;
      } catch (error) {
        if (this.pageActive && seq === this.captchaSeq) {
          this.showError(error.message || "验证码加载失败，请稍后再试");
        }
        return false;
      } finally {
        if (seq === this.captchaSeq) this.captchaLoading = false;
      }
    },
    async handleSubmitError(error) {
      if (error.code === "captcha_required") {
        this.captcha = null;
        this.captchaAnswer = "";
        this.captchaHint = error.message || "请在填写验证码后重新提交";
        await this.refreshCaptcha();
        return;
      }
      if (error.code === "captcha_invalid") {
        await this.refreshCaptcha();
        if (!this.pageActive) return;
        this.showError(error.message || "验证码不正确，请重新填写");
        return;
      }
      this.showError(error.message);
    },
    async submit() {
      if (this.submitting) return;
      if (!this.checkAll()) return;
      if (this.captcha && !this.captchaAnswer.trim()) {
        this.showError("请填写验证码");
        return;
      }
      this.submitting = true;
      try {
        await submitRepairOrder(this.payload());
        if (!this.pageActive) return;
        this.reset();
        $("#SuccessModal").modal("show");
      } catch (error) {
        if (!this.pageActive) return;
        // 换取验证码前先解除提交态，否则 refreshCaptcha 的互斥会拒绝刷新
        this.submitting = false;
        await this.handleSubmitError(error);
      } finally {
        if (this.pageActive) this.submitting = false;
      }
    },
    windowResize: function() {
      this.$nextTick(function() {
        if (!this.pageActive) return;
        $(".footer").attr("style", "");
        $(".footer").removeAttr("style");
        if (
          $(".repair").outerHeight() +
            $(".navbar").outerHeight() +
            $(".footer").outerHeight() <
          $(window).innerHeight()
        ) {
          $(".footer").css("position", "fixed");
          $(".footer").css("bottom", "0");
        }
      });
    }
  },
  mounted() {
    this.pageActive = true;
    $(".navbar").css("position", "relative");
    this.windowResize();
    window.addEventListener("resize", this.windowResize);
  },
  beforeUnmount() {
    this.pageActive = false;
    window.removeEventListener("resize", this.windowResize);
    $(".navbar").attr("style", "");
    $(".navbar").removeAttr("style");
    $(".footer").attr("style", "");
    $(".footer").removeAttr("style");
  }
};
</script>
