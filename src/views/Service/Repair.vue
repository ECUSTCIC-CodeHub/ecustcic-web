<template>
  <div class="repair container px-5 pt-3 pb-5">
    <h1 class="repair-title">故障报修</h1>
    <p class="repair-intro">
      请如实填写故障信息，我们会尽快联系你。同一学号 10 分钟内再次提交需要填写验证码。
    </p>

    <form novalidate @submit.prevent="submit">
      <p v-if="success" class="repair-success" role="status">
        提交成功，工单号：{{ success.id }}，我们会尽快联系你。
      </p>
      <p v-if="formError && !captcha" class="repair-error" role="alert">{{ formError }}</p>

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
            autocomplete="name"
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
            学号
            <span style="color: red;">*</span>
          </label>
        </div>
        <div class="col-md-5 offset-md-1">
          <input
            type="text"
            id="studentNumber"
            name="studentNumber"
            class="form-control"
            placeholder="学号"
            v-model="studentNumber"
            :class="fieldClass('studentNumber')"
            v-bind="ariaAttrs('studentNumber')"
            @input="check('studentNumber')"
            @blur="check('studentNumber')"
            required
            pattern="^1[0-9]{7}$"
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
            autocomplete="tel"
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
      <div class="form-group row">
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

      <div class="website-field" aria-hidden="true">
        <label for="website" class="sr-only">网站</label>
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

      <div v-if="captcha" class="captcha-panel">
        <div class="captcha-head">
          <label for="captchaAnswer" class="captcha-label">验证码</label>
          <span class="captcha-question">{{ captcha.question }}</span>
        </div>
        <p class="captcha-tip">该学号刚刚提交过报修，请计算并填写结果</p>
        <div class="captcha-row">
          <input
            ref="captchaInput"
            type="text"
            id="captchaAnswer"
            name="captchaAnswer"
            class="form-control"
            placeholder="填写计算结果"
            inputmode="numeric"
            autocomplete="off"
            v-model="captchaAnswer"
          />
          <button
            type="button"
            class="btn btn-outline-secondary captcha-refresh"
            :disabled="captchaLoading"
            @click="refreshCaptcha"
          >{{ captchaLoading ? '加载中…' : '换一题' }}</button>
        </div>
        <p v-if="formError" class="repair-error" role="alert">{{ formError }}</p>
        <p v-if="captchaError" class="captcha-error" role="alert">{{ captchaError }}</p>
      </div>

      <div class="row">
        <div class="col-md-6 offset-md-3">
          <button
            type="submit"
            class="btn btn-primary btn-lg btn-block"
            :disabled="submitting"
          >{{ submitting ? '提交中…' : '确认提交' }}</button>
        </div>
      </div>
    </form>
  </div>
</template>

<style scoped>
.repair {
  min-height: 70vh;
  background: #dedede;
}
.repair-title {
  margin: 0.5rem 0;
  font-size: 3rem;
  text-align: center;
  color: var(--ink);
}
.repair-intro {
  margin-bottom: 1.5rem;
  text-align: center;
  color: var(--ink-muted);
}
.website-field {
  position: absolute;
  left: -9999px;
  width: 1px;
  height: 1px;
  overflow: hidden;
}
.captcha-panel {
  max-width: 560px;
  margin: 0 auto 1.5rem;
  padding: 1rem 1.25rem;
  border: 1px solid var(--line);
  border-radius: var(--radius-sm);
  background: var(--surface);
  text-align: left;
}
.captcha-head {
  display: flex;
  align-items: baseline;
  gap: 0.75rem;
}
.captcha-label {
  font-weight: 700;
  color: var(--ink);
}
.captcha-question {
  font-size: 1.35rem;
  font-weight: 700;
  letter-spacing: 0.05em;
  color: var(--accent-dark);
}
.captcha-tip {
  margin: 0.5rem 0 0.75rem;
  color: var(--ink-muted);
  font-size: 0.9rem;
}
.captcha-row {
  display: flex;
  gap: 0.75rem;
}
.captcha-row .form-control {
  flex: 1 1 auto;
}
.captcha-refresh {
  flex: 0 0 auto;
  white-space: nowrap;
}
.captcha-error,
.repair-error {
  margin: 0.75rem 0 0;
  color: #dc3545;
  font-weight: 600;
}
.repair-error {
  text-align: center;
}
.repair-success {
  margin: 1.5rem auto 0;
  max-width: 640px;
  padding: 0.85rem 1rem;
  border-radius: var(--radius-sm);
  background: var(--brand-soft);
  color: var(--brand-dark);
  font-weight: 600;
  text-align: center;
}
</style>

<script>
import { fieldClass, validateRepairForm } from '@/utils/formValidation.mjs';
import { fetchRepairChallenge, submitRepairOrder } from '@/api/repair';

export default {
  name: 'repair',
  data() {
    return {
      name: '',
      studentNumber: '',
      computer: '',
      description: '',
      mobilephone: '',
      qqNumber: '',
      website: '',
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
      formError: '',
      success: null,
      captcha: null,
      captchaAnswer: '',
      captchaError: '',
      captchaLoading: false,
      captchaSeq: 0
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
      const invalid = Boolean(this.checked[name] && this.errors[name]);
      return {
        'aria-invalid': invalid ? 'true' : 'false',
        'aria-describedby': invalid ? `${name}-error` : null
      };
    },
    check(name) {
      this.checked[name] = true;
      this.success = null;
      this.formError = '';
    },
    checkContact() {
      this.check('mobilephone');
      this.check('qqNumber');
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
      this.name = '';
      this.studentNumber = '';
      this.computer = '';
      this.description = '';
      this.mobilephone = '';
      this.qqNumber = '';
      this.website = '';
      this.captchaSeq += 1;
      this.captcha = null;
      this.captchaAnswer = '';
      this.captchaError = '';
      this.captchaLoading = false;
      Object.keys(this.checked).forEach(name => {
        this.checked[name] = false;
      });
    },
    focusCaptcha() {
      this.$nextTick(() => {
        const input = this.$refs.captchaInput;
        if (input && typeof input.focus === 'function') input.focus();
      });
    },
    async refreshCaptcha() {
      if (this.captchaLoading || this.submitting) return false;
      const seq = this.captchaSeq + 1;
      this.captchaSeq = seq;
      this.captchaLoading = true;
      try {
        const data = await fetchRepairChallenge();
        if (!this.pageActive || seq !== this.captchaSeq) return false;
        this.captcha = { token: data.token, question: data.question };
        this.captchaAnswer = '';
        this.captchaError = '';
        this.focusCaptcha();
        return true;
      } catch (error) {
        if (!this.pageActive || seq !== this.captchaSeq) return false;
        this.formError = error.message || '验证码加载失败，请稍后再试';
        return false;
      } finally {
        if (seq === this.captchaSeq) this.captchaLoading = false;
      }
    },
    async handleSubmitError(error) {
      if (error.code === 'captcha_required') {
        this.captcha = null;
        this.captchaAnswer = '';
        this.captchaError = '';
        await this.refreshCaptcha();
        return;
      }
      if (error.code === 'captcha_invalid') {
        this.captchaAnswer = '';
        if (await this.refreshCaptcha()) {
          this.captchaError = error.message || '验证码不正确，请重新填写';
        }
        return;
      }
      this.formError = error.message || '服务似乎暂时不可用呢!';
      this.captchaError = '';
    },
    async submit() {
      if (this.submitting) return;
      if (!this.checkAll()) return;
      if (this.captcha && !this.captchaAnswer.trim()) {
        this.captchaError = '请填写验证码';
        return;
      }
      this.submitting = true;
      this.formError = '';
      let failure = null;
      try {
        const data = await submitRepairOrder(this.payload());
        if (!this.pageActive) return;
        this.success = { id: data.id };
        this.reset();
      } catch (error) {
        failure = error;
      } finally {
        this.submitting = false;
      }
      if (!this.pageActive || !failure) return;
      await this.handleSubmitError(failure);
    }
  },
  mounted() {
    this.pageActive = true;
  },
  beforeUnmount() {
    this.pageActive = false;
  }
};
</script>
