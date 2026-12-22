import assert from 'node:assert/strict'
import test from 'node:test'
import {
  passwordOk,
  validatePasswordForm,
  validateRegisterForm,
  validateRepairForm
} from '../src/lib/utils/formValidation.ts'

const repair = {
  name: '张三',
  studentNumber: '12345678',
  computer: '',
  description: '电脑无法开机',
  mobilephone: '13812345678',
  qqNumber: ''
}

test('报修表单合法输入无错误', () => {
  assert.deepEqual(validateRepairForm(repair), {})
})

test('报修表单字段校验与中文提示', () => {
  const errors = validateRepairForm({
    name: '',
    studentNumber: '123',
    computer: '',
    description: '',
    mobilephone: '',
    qqNumber: ''
  })
  assert.equal(errors.name, '请填写姓名')
  assert.equal(errors.studentNumber, '请填写学工号')
  assert.equal(errors.description, '请填写问题描述')
  assert.equal(errors.mobilephone, '手机号和QQ号至少填写一个')
  assert.equal(errors.qqNumber, '手机号和QQ号至少填写一个')
})

test('报修表单学工号三种格式与长度边界', () => {
  for (const value of ['12345678', 'Y12345678', 'y12345678', '12345']) {
    assert.equal(validateRepairForm({ ...repair, studentNumber: value }).studentNumber, undefined, value)
  }
  assert.equal(validateRepairForm({ ...repair, studentNumber: '1234' }).studentNumber, '请填写学工号')
  assert.equal(validateRepairForm({ ...repair, name: 'a'.repeat(21) }).name, '姓名不能超过20个字符')
  assert.equal(validateRepairForm({ ...repair, description: 'b'.repeat(201) }).description, '问题描述不能超过200个字符')
  assert.equal(validateRepairForm({ ...repair, computer: 'c'.repeat(21) }).computer, '电脑型号不能超过20个字符')
})

test('报修表单手机号与 QQ 格式', () => {
  assert.equal(validateRepairForm({ ...repair, mobilephone: '23812345678' }).mobilephone, '请填写以1开头的11位手机号')
  assert.equal(validateRepairForm({ ...repair, mobilephone: '', qqNumber: '01234' }).qqNumber, '请填写首位非0的5至12位QQ号')
  assert.deepEqual(validateRepairForm({ ...repair, mobilephone: '', qqNumber: '12345' }), {})
})

test('注册与改密表单校验', () => {
  const register = { username: 'student+repair@mail.ecust.edu.cn', password: 'Abcdefg1', passwordAgain: 'Abcdefg1' }
  assert.deepEqual(validateRegisterForm(register), {})
  assert.equal(validateRegisterForm({ ...register, username: 'bad@' }).username, '请填写正确的邮箱')
  assert.equal(validateRegisterForm({ ...register, passwordAgain: 'Abcdefg2' }).passwordAgain, '输入不一致')
  assert.equal(validateRegisterForm({ ...register, password: 'abc' }).password, '密码须为8至20位，包含大写字母、小写字母和数字，且不能含空白字符')

  const password = { oldPassword: 'old123', newPassword: 'Abcdefg1', newPasswordAgain: 'Abcdefg1' }
  assert.deepEqual(validatePasswordForm(password), {})
  assert.equal(validatePasswordForm({ ...password, oldPassword: '' }).oldPassword, '请输入正确的密码')
  assert.equal(validatePasswordForm({ ...password, newPassword: 'Abc defg1' }).newPassword, '密码须为8至20位，包含大写字母、小写字母和数字，且不能含空白字符')
  assert.equal(passwordOk('Abcdefg1'), true)
  assert.equal(passwordOk('Abcdefg'), false)
})
