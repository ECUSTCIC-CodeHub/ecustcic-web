import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { runInNewContext } from "node:vm";
import { compileScript, parse } from "@vue/compiler-sfc";
import { computed, reactive } from "vue";
import * as validation from "../src/utils/formValidation.mjs";

const {
  passwordFailures,
  validateRepairForm,
  validateRegisterForm,
  validatePasswordForm
} = validation;

const repair = {
  name: "张三",
  studentNumber: "12345678",
  computer: "",
  description: "电脑无法开机",
  mobilephone: "13812345678",
  qqNumber: ""
};
const register = {
  username: "student+repair@mail.ecust.edu.cn",
  password: "Abcdefg1",
  passwordAgain: "Abcdefg1"
};
const password = {
  oldPassword: "old123",
  newPassword: "Abcdefg1",
  newPasswordAgain: "Abcdefg1"
};
const passwordMessage = "密码须为8至20位，包含大写字母、小写字母和数字，且不能含空白字符";
const contactMessage = "手机号和QQ号至少填写一个";
const forms = [
  { name: "报修", file: "Service/Repair.vue", valid: repair, action: "commitRepair", url: "/api/repair/new" },
  { name: "注册", file: "User/Register.vue", valid: register, action: "cbfn", url: "/api/user/register" },
  { name: "修改密码", file: "User/Password.vue", valid: password, action: "cbfn", url: "/api/user/password" }
];

const componentExpressions = new Map(await Promise.all(forms.map(async ({ file }) => {
  const source = await readFile(new URL(`../src/views/${file}`, import.meta.url), "utf8");
  const { descriptor, errors } = parse(source);
  assert.deepEqual(errors, []);
  const script = compileScript(descriptor, { id: file });
  const declaration = script.scriptAst.find(node => node.type === "ExportDefaultDeclaration").declaration;
  return [file, script.content.slice(declaration.start, declaration.end)];
})));

function createForm(file) {
  const captchas = [];
  const requests = [];
  const jquery = new Proxy({}, { get: () => () => jquery });
  const component = runInNewContext(`(${componentExpressions.get(file)})`, {
    ...validation,
    $: () => jquery,
    Modal: {},
    Loading: {},
    AnimWords: {},
    TencentCaptcha: class {
      constructor(appId, callback) {
        this.appId = appId;
        this.callback = callback;
        this.shown = false;
        captchas.push(this);
      }
      show() { this.shown = true; }
    },
    window: { removeEventListener() {} },
    clearTimeout,
    console
  });
  const form = reactive(component.data());
  for (const [name, method] of Object.entries(component.methods)) {
    form[name] = method.bind(form);
  }
  for (const [name, getter] of Object.entries(component.computed)) {
    const value = computed(() => getter.call(form));
    Object.defineProperty(form, name, { get: () => value.value });
  }
  form.globals = { TencentAPPID: "test-app-id" };
  form.$ajax = {
    post(url, body) {
      requests.push({ url, body: structuredClone(body) });
      return Promise.resolve({ data: { ret: 0 } });
    }
  };
  form.pageActive = true;
  return { form, captchas, requests, unmount: () => component.beforeUnmount.call(form) };
}

function submit({ form }, action) {
  form.formValidate(form[action]);
}

const captchaSuccess = { ret: 0, ticket: "test-ticket", randstr: "test-randstr" };

test("报修保留原有学号与手机号规则，电脑型号可空，电话或QQ任一有效即可", () => {
  assert.deepEqual(validateRepairForm(repair), {});
  assert.deepEqual(validateRepairForm({ ...repair, mobilephone: "10000000000" }), {});
  assert.deepEqual(validateRepairForm({ ...repair, mobilephone: "", qqNumber: "12345" }), {});
  assert.deepEqual(validateRepairForm({ ...repair, qqNumber: "123456789012" }), {});
});

for (const [field, max, message] of [
  ["name", 20, "姓名不能超过20个字符"],
  ["computer", 20, "电脑型号不能超过20个字符"],
  ["description", 200, "问题描述不能超过200个字符"]
]) {
  test(`报修${field}的长度上限按字符计数，允许边界并拒绝超长`, () => {
    assert.deepEqual(validateRepairForm({ ...repair, [field]: "中".repeat(max) }), {});
    assert.equal(validateRepairForm({ ...repair, [field]: "中".repeat(max + 1) })[field], message);
  });
}

test("报修必填姓名与描述拒绝空白及空数组，错误为中文且不抛异常", () => {
  for (const value of ["", " \t\n\u3000", [], null, undefined]) {
    assert.equal(validateRepairForm({ ...repair, name: value }).name, "请填写姓名");
    assert.equal(validateRepairForm({ ...repair, description: value }).description, "请填写问题描述");
  }
});

test("报修联系方式全空或只有空白时同时提示至少填写一个", () => {
  for (const value of ["", " \t\n\u3000", []]) {
    const errors = validateRepairForm({ ...repair, mobilephone: value, qqNumber: value });
    assert.equal(errors.mobilephone, contactMessage);
    assert.equal(errors.qqNumber, contactMessage);
  }
});

for (const [field, invalid, message] of [
  ["studentNumber", ["", "1234567", "123456789", "22345678", "1234567a", "１２３４５６７８", "12345678\n", 12345678, ["12345678"]], "请填写以1开头的8位学号"],
  ["mobilephone", [" ", "1381234567", "138123456789", "23812345678", "+8613812345678", "138-1234-5678", " 13812345678", "13812345678\n", "１３８１２３４５６７８", 13812345678, ["13812345678"], []], "请填写以1开头的11位手机号"],
  ["qqNumber", [" ", "1234", "1234567890123", "01234", "1234a", "12345 ", "12345\n", "１２３４５", 12345, ["12345"], []], "请填写首位非0的5至12位QQ号"]
]) {
  test(`报修${field}拒绝格式错误和隐式类型转换，另一有效联系方式不能掩盖错误`, () => {
    for (const value of invalid) {
      const errors = validateRepairForm({ ...repair, qqNumber: "12345", [field]: value });
      assert.equal(errors[field], message, JSON.stringify(value));
    }
  });
}

test("可选电脑型号拒绝数组，不能借空数组跳过字段类型检查", () => {
  assert.equal(validateRepairForm({ ...repair, computer: [] }).computer, "请填写正确的电脑型号");
});

test("注册允许常见邮箱别名、中文邮箱、带引号的本地部分和国际化域名", () => {
  for (const username of [register.username, "STUDENT@EXAMPLE.COM", "用户@例子.中国", '"first last"@example.com', '"a@b"@example.com', "user@xn--fsqu00a.xn--fiqs8s"]) {
    assert.deepEqual(validateRegisterForm({ ...register, username }), {}, username);
  }
});

test("注册拒绝空白、空数组、缺少域名及畸形邮箱", () => {
  for (const username of ["", " \t\n", [], ["student", "@", "example.com"], [register.username], null, undefined, "user", "@example.com", "user@", "user@@example.com", "user@example", "user@example.c", "user@127.0.0.1", "user@example..com", "user@-example.com", "user@example-.com", "user@exa_mple.com", ".user@example.com", "user.@example.com", "first..last@example.com", "first last@example.com", "user@example.com\n", "user@exam\u200bple.com", "user@exam\u3000ple.com", "user@example.ｃｏｍ", "user@example.\u{e0020}com", "user\ud800@example.com"]) {
    assert.equal(validateRegisterForm({ ...register, username }).username, "请填写正确的邮箱", JSON.stringify(username));
  }
});

test("邮箱保留本地部分64字节、域名254字节和单段63字符边界", () => {
  const domain254 = `${"a".repeat(63)}.${"b".repeat(63)}.${"c".repeat(63)}.${"d".repeat(62)}`;
  const accepted = [`${"a".repeat(64)}@example.com`, `${"中".repeat(21)}a@example.com`, `user@${domain254}`];
  const rejected = [`${"a".repeat(65)}@example.com`, `${"中".repeat(22)}@example.com`, `user@${"a".repeat(64)}.com`, `user@${domain254}d`];
  for (const username of accepted) assert.deepEqual(validateRegisterForm({ ...register, username }), {});
  for (const username of rejected) assert.equal(validateRegisterForm({ ...register, username }).username, "请填写正确的邮箱");
});

test("密码接受8位和20位边界、符号以及原库支持的非ASCII大小写", () => {
  for (const value of ["Abcdefg1", `A1${"b".repeat(18)}`, "Abc123!@", "Äbcdefg1", "Aé123456"]) {
    assert.deepEqual(passwordFailures(value), []);
    assert.deepEqual(validateRegisterForm({ ...register, password: value, passwordAgain: value }), {});
    assert.deepEqual(validatePasswordForm({ ...password, newPassword: value, newPasswordAgain: value }), {});
  }
});

for (const [rule, value] of [
  ["min", "Abcdef1"], ["max", `A1${"b".repeat(19)}`], ["uppercase", "abcdefg1"],
  ["lowercase", "ABCDEFG1"], ["digits", "Abcdefgh"], ["spaces", "Abcdef1 "],
  ["spaces", "Abc\tdef1"], ["spaces", "Abc\ndef1"], ["spaces", "Abc\u00a0def1"], ["spaces", "Abc\u3000def1"]
]) {
  test(`密码拒绝${rule}边界 ${JSON.stringify(value)}，注册和修改密码规则一致`, () => {
    assert.ok(passwordFailures(value).includes(rule));
    assert.equal(validateRegisterForm({ ...register, password: value, passwordAgain: value }).password, passwordMessage);
    assert.equal(validatePasswordForm({ ...password, newPassword: value, newPasswordAgain: value }).newPassword, passwordMessage);
  });
}

test("密码与确认字段拒绝空数组及包装成数组的合法密码", () => {
  for (const value of [[], ["Abcdefg1"], null, undefined]) {
    assert.ok(passwordFailures(value).length > 0);
    const registration = validateRegisterForm({ ...register, password: value, passwordAgain: value });
    assert.equal(registration.password, passwordMessage);
    assert.equal(registration.passwordAgain, "输入不一致");
    const change = validatePasswordForm({ ...password, newPassword: value, newPasswordAgain: value });
    assert.equal(change.newPassword, passwordMessage);
    assert.equal(change.newPasswordAgain, "输入不一致");
  }
});

test("密码确认必须非空且精确匹配，不裁剪空白或忽略大小写", () => {
  for (const value of ["", " \t", [], "abcdefg1", "Abcdefg1 ", "Abcdefg2"]) {
    assert.equal(validateRegisterForm({ ...register, passwordAgain: value }).passwordAgain, "输入不一致");
    assert.equal(validatePasswordForm({ ...password, newPasswordAgain: value }).newPasswordAgain, "输入不一致");
  }
});

test("原密码保留至少6位规则，不套用新密码的强度限制", () => {
  for (const oldPassword of ["123456", "abcdef", "a".repeat(21)]) {
    assert.deepEqual(validatePasswordForm({ ...password, oldPassword }), {});
  }
  for (const oldPassword of ["", "12345", "      ", [], null, undefined]) {
    assert.equal(validatePasswordForm({ ...password, oldPassword }).oldPassword, "请输入正确的密码");
  }
});

for (const config of forms) {
  test(`${config.name}空表提交不打开验证码，修改字段后清除错误并允许再次提交`, () => {
    const state = createForm(config.file);
    const { form, captchas, requests } = state;
    for (const field of Object.keys(config.valid)) assert.equal(form.fieldClass(field), "");
    submit(state, config.action);
    assert.equal(captchas.length, 0);
    assert.equal(requests.length, 0);
    assert.ok(Object.values(form.checked).every(Boolean));
    assert.ok(Object.keys(form.errors).length > 0);
    for (const field of Object.keys(form.errors)) assert.equal(form.fieldClass(field), "is-invalid");
    Object.assign(form, config.valid);
    assert.deepEqual(form.errors, {});
    for (const field of Object.keys(config.valid)) assert.equal(form.fieldClass(field), "is-valid");
    submit(state, config.action);
    assert.equal(captchas.length, 1);
    assert.equal(captchas[0].shown, true);
    assert.equal(captchas[0].appId, "test-app-id");
    assert.equal(requests.length, 0);
    captchas[0].callback(captchaSuccess);
    assert.equal(requests.length, 1);
    assert.equal(requests[0].url, config.url);
    assert.equal(requests[0].body.ticket, captchaSuccess.ticket);
    assert.equal(requests[0].body.randstr, captchaSuccess.randstr);
    if (config.file === "User/Register.vue") {
      assert.deepEqual(requests[0].body, {
        username: register.username, password: register.password,
        ticket: captchaSuccess.ticket, randstr: captchaSuccess.randstr
      });
    } else if (config.file === "User/Password.vue") {
      assert.deepEqual(requests[0].body, {
        old_password: password.oldPassword, new_password: password.newPassword,
        ticket: captchaSuccess.ticket, randstr: captchaSuccess.randstr
      });
    }
  });

  test(`${config.name}验证码等待期间字段变为无效时阻止网络提交`, () => {
    const state = createForm(config.file);
    Object.assign(state.form, config.valid);
    submit(state, config.action);
    const field = Object.keys(config.valid)[0];
    state.form[field] = "";
    state.captchas[0].callback(captchaSuccess);
    assert.equal(state.requests.length, 0);
    assert.equal(state.form.fieldClass(field), "is-invalid");
    state.form[field] = config.valid[field];
    assert.equal(state.form.fieldClass(field), "is-valid");
    submit(state, config.action);
    state.captchas[1].callback(captchaSuccess);
    assert.equal(state.requests.length, 1);
  });

  test(`${config.name}验证码取消和页面卸载后的回调不发送请求`, () => {
    const state = createForm(config.file);
    Object.assign(state.form, config.valid);
    submit(state, config.action);
    state.captchas[0].callback({ ret: 2 });
    assert.equal(state.requests.length, 0);
    submit(state, config.action);
    state.unmount();
    state.captchas[1].callback(captchaSuccess);
    assert.equal(state.requests.length, 0);
  });
}

test("报修缺少联系方式会阻止提交，补QQ后两个联系方式错误同步消失", () => {
  const state = createForm("Service/Repair.vue");
  Object.assign(state.form, repair, { mobilephone: "" });
  submit(state, "commitRepair");
  assert.equal(state.captchas.length, 0);
  assert.equal(state.form.errors.mobilephone, contactMessage);
  assert.equal(state.form.errors.qqNumber, contactMessage);
  state.form.qqNumber = "12345";
  state.form.checkContact();
  assert.deepEqual(state.form.errors, {});
  assert.equal(state.form.fieldClass("mobilephone"), "is-valid");
  assert.equal(state.form.fieldClass("qqNumber"), "is-valid");
  submit(state, "commitRepair");
  state.captchas[0].callback(captchaSuccess);
  assert.deepEqual(state.requests[0].body, {
    name: repair.name, student_number: repair.studentNumber, computer: "", description: repair.description,
    mobilephone: "", qqnumber: "12345", ticket: captchaSuccess.ticket, randstr: captchaSuccess.randstr
  });
});

for (const [file, valid, field, confirmation, action] of [
  ["User/Register.vue", register, "password", "passwordAgain", "cbfn"],
  ["User/Password.vue", password, "newPassword", "newPasswordAgain", "cbfn"]
]) {
  test(`${file}修改已确认密码立即使确认失效，修正后错误与强度标记恢复`, () => {
    const state = createForm(file);
    const { form, captchas, requests } = state;
    assert.equal(form.passwordBadgeClass("uppercase"), "");
    Object.assign(form, valid);
    submit(state, action);
    form[field] = "abcdefg2";
    assert.equal(form.errors[field], passwordMessage);
    assert.equal(form.errors[confirmation], "输入不一致");
    assert.equal(form.passwordBadgeClass("uppercase"), "badge-danger");
    captchas[0].callback(captchaSuccess);
    assert.equal(requests.length, 0);
    form[field] = "Abcdefg2";
    assert.equal(form.errors[field], undefined);
    assert.equal(form.passwordBadgeClass("uppercase"), "badge-success");
    assert.equal(form.errors[confirmation], "输入不一致");
    submit(state, action);
    assert.equal(captchas.length, 1);
    form[confirmation] = "Abcdefg2";
    assert.deepEqual(form.errors, {});
    assert.equal(form.fieldClass(confirmation), "is-valid");
    submit(state, action);
    captchas[1].callback(captchaSuccess);
    assert.equal(requests.length, 1);
    assert.equal(requests[0].body[file.includes("Register") ? "password" : "new_password"], "Abcdefg2");
  });
}

test("重新发送激活邮件也执行完整校验，失败后修正可再次提交", () => {
  const state = createForm("User/Register.vue");
  Object.assign(state.form, register, { passwordAgain: "different" });
  submit(state, "resendVerifyEmail");
  assert.equal(state.captchas.length, 0);
  state.form.passwordAgain = register.password;
  submit(state, "resendVerifyEmail");
  state.captchas[0].callback(captchaSuccess);
  assert.deepEqual(state.requests, [{ url: "/api/user/resend-verify-email", body: {
    username: register.username, password: register.password, ticket: captchaSuccess.ticket, randstr: captchaSuccess.randstr
  } }]);
});
