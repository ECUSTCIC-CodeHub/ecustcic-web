<template>
  <div class="repair container px-5 pt-3 pb-5">
    <AnimWords text="故障报修" :animation="false" fontSize="3rem" />
    <form novalidate @submit.prevent="formValidate(commitRepair)">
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
            @input="check('name')"
          />
          <div v-if="checked.name && errors.name" class="invalid-feedback" role="alert">{{ errors.name }}</div>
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
            @input="check('studentNumber')"
            @blur="check('studentNumber')"
            required
            pattern="^1[0-9]{7}$"
          />
          <div v-if="checked.studentNumber && errors.studentNumber" class="invalid-feedback" role="alert">{{ errors.studentNumber }}</div>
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
            @input="check('computer')"
          />
          <div v-if="checked.computer && errors.computer" class="invalid-feedback" role="alert">{{ errors.computer }}</div>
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
            @input="check('description')"
          />
          <div v-if="checked.description && errors.description" class="invalid-feedback" role="alert">{{ errors.description }}</div>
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
            @input="checkContact"
            pattern="^1[0-9]{10}$"
          />
          <div v-if="checked.mobilephone && errors.mobilephone" class="invalid-feedback" role="alert">{{ errors.mobilephone }}</div>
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
            @input="checkContact"
            pattern="^[1-9][0-9]{4,11}$"
          />
          <div v-if="checked.qqNumber && errors.qqNumber" class="invalid-feedback" role="alert">{{ errors.qqNumber }}</div>
        </div>
      </div>
      <div class="row">
        <div class="col-md-6 offset-md-3">
          <button
            type="submit"
            class="btn btn-primary btn-lg btn-block"
          >确认提交</button>
        </div>
      </div>
    </form>

    <!-- SuccessModal -->
    <Modal title="Success" text="提交成功!"></Modal>
    <!-- FailModal -->
    <Modal title="Error" :text="errorText"></Modal>
  </div>
</template>

<style scoped>
.repair {
  background: #dedede;
}
</style>

<script>
import $ from "jquery";
import Modal from "@/components/Modal.vue";
import AnimWords from "@/components/AnimWords.vue";
import { fieldClass, validateRepairForm } from "@/utils/formValidation.mjs";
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
      checked: {
        name: false,
        studentNumber: false,
        computer: false,
        description: false,
        mobilephone: false,
        qqNumber: false
      },
      pageActive: false,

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
    formValidate(callback) {
      if (!this.checkAll()) return;
      // eslint-disable-next-line no-undef
      const captcha = new TencentCaptcha(this.globals.TencentAPPID, res => {
        if (this.pageActive && this.checkAll()) callback(res);
      });
      captcha.show();
    },
    commitRepair: function(res) {
      if (res.ret === 0) {
        this.$ajax
          .post("/api/repair/new", {
            name: this.name,
            student_number: this.studentNumber,
            computer: this.computer,
            description: this.description,
            mobilephone: this.mobilephone,
            qqnumber: this.qqNumber,
            ticket: res.ticket,
            randstr: res.randstr
          })
          .then(res => {
            if (!this.pageActive) return;
            if (res.data.ret === 0) {
              $("#SuccessModal").modal("show");
            } else {
              this.errorText = res.data.msg;
              $("#ErrorModal").modal("show");
            }
          })
          .catch(error => {
            if (!this.pageActive) return;
            console.log(error);
            this.errorText = "服务似乎暂时不可用呢!";
            $("#ErrorModal").modal("show");
          });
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
