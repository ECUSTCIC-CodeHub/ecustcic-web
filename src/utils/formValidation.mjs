import PasswordValidator from "password-validator";

function isEmpty(value) {
  return typeof value !== "string" || value.trim().length === 0;
}

function byteLength(value) {
  try {
    return encodeURIComponent(value).replace(/%[A-F\d]{2}/gi, "x").length;
  } catch (_) {
    return Infinity;
  }
}

function isEmail(value) {
  if (typeof value !== "string") return false;
  const separator = value.lastIndexOf("@");
  if (separator < 1) return false;
  const user = value.slice(0, separator);
  const domain = value.slice(separator + 1);
  if (byteLength(user) > 64 || byteLength(domain) > 254) return false;
  const labels = domain.split(".");
  const tld = labels.pop();
  if (!labels.length || !/^([a-z\u00a1-\uffff]{2,}|xn[a-z0-9-]{2,})$/i.test(tld)) {
    return false;
  }
  if (/[\s\u2002-\u200B\u202F\u205F\u3000\uFEFF\uDB40\uDC20]/u.test(domain)) return false;
  if (/[\uff01-\uff5e]/u.test(domain)) return false;
  if (tld.length > 63 || labels.some(label =>
    label.length > 63 ||
    !/^[a-z\u00a1-\uffff0-9-]+$/i.test(label) ||
    label.startsWith("-") || label.endsWith("-")
  )) return false;
  if (user.startsWith('"') && user.endsWith('"')) {
    // eslint-disable-next-line no-control-regex
    return /^([\s\x01-\x08\x0b\x0c\x0e-\x1f\x7f\x21\x23-\x5b\x5d-\x7e\u00A0-\uD7FF\uF900-\uFDCF\uFDF0-\uFFEF]|(\\[\x01-\x09\x0b\x0c\x0d-\x7f\u00A0-\uD7FF\uF900-\uFDCF\uFDF0-\uFFEF]))*$/.test(user.slice(1, -1));
  }
  return user.split(".").every(part =>
    /^[a-z\d!#$%&'*+/=?^_`{|}~\u00A0-\uD7FF\uF900-\uFDCF\uFDF0-\uFFEF-]+$/i.test(part)
  );
}

export function passwordFailures(value) {
  return new PasswordValidator()
    .is().min(8)
    .is().max(20)
    .has().uppercase()
    .has().lowercase()
    .has().digits()
    .has().not().spaces()
    .validate(typeof value === "string" ? value : "", { list: true });
}

// 学工号：8 位数字、Y + 8 位数字（Y 不区分大小写）或 5 位数字
const studentNumberPattern = /^(?:[0-9]{8}|[Yy][0-9]{8}|[0-9]{5})$/;

export function validateRepairForm(values) {
  const errors = {};
  if (isEmpty(values.name)) errors.name = "请填写姓名";
  else if (values.name.trim().length > 20) errors.name = "姓名不能超过20个字符";
  if (typeof values.studentNumber !== "string" || !studentNumberPattern.test(values.studentNumber)) {
    errors.studentNumber = "请填写学工号";
  }
  if (typeof values.computer !== "string") errors.computer = "请填写正确的电脑型号";
  else if (values.computer.trim().length > 20) errors.computer = "电脑型号不能超过20个字符";
  if (isEmpty(values.description)) errors.description = "请填写问题描述";
  else if (values.description.trim().length > 200) errors.description = "问题描述不能超过200个字符";
  if (typeof values.mobilephone !== "string" || (values.mobilephone !== "" && !/^1[0-9]{10}$/.test(values.mobilephone))) {
    errors.mobilephone = "请填写以1开头的11位手机号";
  }
  if (typeof values.qqNumber !== "string" || (values.qqNumber !== "" && !/^[1-9][0-9]{4,11}$/.test(values.qqNumber))) {
    errors.qqNumber = "请填写首位非0的5至12位QQ号";
  }
  if (isEmpty(values.mobilephone) && isEmpty(values.qqNumber)) {
    errors.mobilephone = "手机号和QQ号至少填写一个";
    errors.qqNumber = errors.mobilephone;
  }
  return errors;
}

export function validateRegisterForm(values) {
  const errors = {};
  if (!isEmail(values.username)) errors.username = "请填写正确的邮箱";
  if (passwordFailures(values.password).length) {
    errors.password = "密码须为8至20位，包含大写字母、小写字母和数字，且不能含空白字符";
  }
  if (isEmpty(values.passwordAgain) || values.passwordAgain !== values.password) {
    errors.passwordAgain = "输入不一致";
  }
  return errors;
}

export function validatePasswordForm(values) {
  const errors = {};
  if (isEmpty(values.oldPassword) || values.oldPassword.length < 6) {
    errors.oldPassword = "请输入正确的密码";
  }
  if (passwordFailures(values.newPassword).length) {
    errors.newPassword = "密码须为8至20位，包含大写字母、小写字母和数字，且不能含空白字符";
  }
  if (isEmpty(values.newPasswordAgain) || values.newPasswordAgain !== values.newPassword) {
    errors.newPasswordAgain = "输入不一致";
  }
  return errors;
}

export function fieldClass(errors, checked, name) {
  if (!checked[name]) return "";
  return errors[name] ? "is-invalid" : "is-valid";
}
