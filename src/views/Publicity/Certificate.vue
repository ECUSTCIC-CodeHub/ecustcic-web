<template>
  <div class="certificate-container">
    <!-- 顶部区域：标题和说明 -->
    <div class="cic-hero">
      <vue-particles
        color="#7fafec"
        :particleOpacity="0.7"
        :particlesNumber="80"
        shapeType="circle"
        :particleSize="6"
        linesColor="#7fafec"
        :linesWidth="3"
        :lineLinked="true"
        :lineOpacity="0.4"
        :linesDistance="150"
        :moveSpeed="3"
        :hoverEffect="false"
        hoverMode="grab"
        :clickEffect="false"
        clickMode="push"
        class="cic-hero-particles"
      ></vue-particles>
      <div class="cic-hero-overlay">
        <span class="cic-hero-tag">CIC · PUBLICITY</span>
        <h1>荣誉证书生成</h1>
        <p>填写信息，生成专属荣誉证书</p>
      </div>
    </div>

    <div class="container">
      <div class="row">
        <!-- 左侧表单 -->
        <div class="col-md-6">
          <div class="certificate-card">
            <div class="card-header">
              <h2>证书信息填写</h2>
              <p class="text-muted">请填写以下信息，系统将为您生成荣誉证书</p>
            </div>
            
            <div class="card-body">
              <form @submit.prevent="submitForm">
                <div class="form-group">
                  <label for="name">姓名/昵称 <span class="required">*</span></label>
                  <input 
                    type="text" 
                    id="name" 
                    v-model="formData.name" 
                    class="form-control" 
                    required
                    placeholder="请输入证书获得者姓名/昵称"
                  >
                </div>
                
                <div class="form-group">
                  <label for="descriptionTitle">荣誉称号 <span class="required">*</span></label>
                  <div class="input-group">
                    <select 
                      class="form-control" 
                      v-model="selectedTitle" 
                      @change="onTitleChange"
                    >
                      <option value="">-- 请选择或自定义 --</option>
                      <option value="优秀群友">优秀群友</option>
                      <option value="优秀群主">优秀群主</option>
                      <option value="优秀管理员">优秀管理员</option>
                      <option value="优秀机器人">优秀机器人</option>
                      <option value="优秀复读机">优秀复读机</option>
                      <option value="优秀志愿者">优秀志愿者</option>
                      <option value="custom">自定义...</option>
                    </select>
                  </div>
                  <input 
                    v-if="selectedTitle === 'custom'"
                    type="text" 
                    id="customTitle" 
                    v-model="formData.descriptionTitle" 
                    class="form-control mt-2" 
                    required
                    placeholder="请输入自定义荣誉称号"
                  >
                </div>
                
                <div class="form-group">
                  <label for="descriptionPrefix">描述前缀 <span class="required">*</span></label>
                  <textarea 
                    id="descriptionPrefix" 
                    v-model="formData.descriptionPrefix" 
                    class="form-control" 
                    required
                    rows="2"
                  ></textarea>
                  <small class="form-text text-muted">示例：在二零二四到二零二五学年表现优秀，在活跃社团群聊气氛方面发挥了先锋模范作用，被评为我社</small>
                </div>
                
                <div class="form-group">
                  <label for="descriptionSuffix">描述后缀 <span class="required">*</span></label>
                  <textarea 
                    id="descriptionSuffix" 
                    v-model="formData.descriptionSuffix" 
                    class="form-control" 
                    required
                    rows="2"
                  ></textarea>
                  <small class="form-text text-muted">示例：，特发此证，以资鼓励</small>
                </div>

                <div class="form-group">
                  <label>证书方向 <span class="required">*</span></label>
                  <div class="certificate-orientation">
                    <div class="form-check form-check-inline">
                      <input 
                        class="form-check-input" 
                        type="radio" 
                        name="orientation" 
                        id="horizontal" 
                        value="horizontal" 
                        v-model="certificateOrientation"
                      >
                      <label class="form-check-label" for="horizontal">
                        横版证书
                      </label>
                    </div>
                    <div class="form-check form-check-inline">
                      <input 
                        class="form-check-input" 
                        type="radio" 
                        name="orientation" 
                        id="vertical" 
                        value="vertical" 
                        v-model="certificateOrientation"
                      >
                      <label class="form-check-label" for="vertical">
                        竖版证书
                      </label>
                    </div>
                  </div>
                </div>
                
                <div class="form-submit">
                  <button type="submit" class="btn btn-primary btn-submit" :disabled="isSubmitting">
                    {{ isSubmitting ? '生成中...' : '生成证书' }}
                  </button>
                </div>
              </form>
            </div>
            
            <div class="card-footer">
              <h4>使用说明：</h4>
              <p>仅供娱乐，华东理工大学CIC计算机信息交流协会不对生成证书内容负责！</p>
            </div>
          </div>
        </div>
        
        <!-- 右侧预览 -->
        <div class="col-md-6">
          <div class="certificate-preview-card" v-if="certificateUrl">
            <div class="card-header">
              <h2>证书预览</h2>
            </div>
            <div class="preview-container">
              <img :src="certificateUrl" alt="荣誉证书" class="certificate-image">
            </div>
            <div class="download-container">
              <button @click="downloadCertificate" class="btn btn-success btn-download">
                下载证书
              </button>
            </div>
          </div>
          <div class="certificate-placeholder" v-else>
            <div class="placeholder-content">
              <i class="fa fa-certificate placeholder-icon"></i>
              <h3>证书预览区</h3>
              <p>填写左侧表单并点击"生成证书"按钮后，证书将显示在此处</p>
            </div>
          </div>
        </div>
      </div>
    </div>
  </div>
</template>

<script>
import axios from 'axios';

export default {
  name: "certificate",
  data() {
    return {
      formData: {
        name: "",
        descriptionTitle: "",
        descriptionPrefix: "在二零二四到二零二五学年表现优秀，在活跃社团群聊气氛方面发挥了先锋模范作用，被评为我社",
        descriptionSuffix: "，特发此证，以资鼓励"
      },
      selectedTitle: "",
      certificateOrientation: "horizontal", // 默认选择横版证书
      isSubmitting: false,
      disposed: false,
      requestVersion: 0,
      cancelRequest: null,
      certificateUrl: null,
      apiError: null
    };
  },
  methods: {
    onTitleChange() {
      // 如果选择了预设选项，则直接设置到formData中
      if (this.selectedTitle && this.selectedTitle !== 'custom') {
        this.formData.descriptionTitle = this.selectedTitle;
      } else if (this.selectedTitle === 'custom') {
        // 如果选择了自定义，则清空当前值，让用户输入
        this.formData.descriptionTitle = '';
      }
    },
    
    submitForm() {
      if (this.isSubmitting || this.disposed) return;
      // 表单验证
      if (!this.formData.name || !this.formData.descriptionTitle || 
          !this.formData.descriptionPrefix || !this.formData.descriptionSuffix ||
          !this.certificateOrientation) {
        this.apiError = "请填写所有必填字段并选择证书方向";
        return;
      }
      
      const version = ++this.requestVersion;
      const source = axios.CancelToken.source();
      this.cancelRequest = () => source.cancel("证书生成已取消");
      this.isSubmitting = true;
      this.apiError = null;
      
      // 清理之前的URL对象（如果存在）
      if (this.certificateUrl) {
        URL.revokeObjectURL(this.certificateUrl);
        this.certificateUrl = null;
      }
      
      // 获取当前日期并格式化为中文格式（年月日）
      const today = new Date();
      const year = today.getFullYear();
      const month = today.getMonth() + 1; // 月份从0开始，需要+1
      const day = today.getDate();
      const formattedDate = `${year}年${month}月${day}日`;
      
      // 构建API请求数据
      const apiData = {
        title: "荣誉证书",
        subtitle: "CERTIFICATE OF HONOR",
        text: "",
        name: this.formData.name,
        descriptionPrefix: this.formData.descriptionPrefix,
        descriptionSuffix: this.formData.descriptionSuffix,
        descriptionTitle: this.formData.descriptionTitle,
        signatureName1: formattedDate,
        signatureTitle1: "日期",
        signatureName2: "CIC计算机信息交流协会",
        signatureTitle2: "发证单位"
      };
      
      // 根据选择的证书方向确定模板ID
      const templateId = this.certificateOrientation === 'horizontal' 
        ? 'ep-KmswvuJyDYRF'  // 横版证书模板ID
        : 'ep-Qq0aaRBjgQVS'; // 竖版证书模板ID
      
      // 调用证书生成API，设置responseType为blob以接收二进制数据
      axios.post('https://ciczs.bestzyq.cn/', apiData, {
        headers: {
          'Content-Type': 'application/json',
          'OE-TEMPLATE-ID': templateId
        },
        cancelToken: source.token,
        responseType: 'blob' // 设置响应类型为blob，用于接收二进制图片数据
      })
      .then(response => {
        if (this.disposed || version !== this.requestVersion) return;
        // 处理返回的PNG图片数据
        const blob = new Blob([response.data], { type: 'image/png' });
        
        // 创建一个本地URL，用于显示和下载图片
        this.certificateUrl = URL.createObjectURL(blob);
      })
      .catch(error => {
        if (this.disposed || version !== this.requestVersion || axios.isCancel(error)) return;
        console.error('证书生成失败:', error);
        this.apiError = '证书生成失败，请稍后重试';
        alert('证书生成失败，请稍后重试');
      })
      .finally(() => {
        if (!this.disposed && version === this.requestVersion) {
          this.isSubmitting = false;
          this.cancelRequest = null;
        }
      });
    },
    
    resetForm() {
      this.requestVersion += 1;
      if (this.cancelRequest) this.cancelRequest();
      this.cancelRequest = null;
      this.isSubmitting = false;
      // 清理之前的URL对象（如果存在）
      if (this.certificateUrl) {
        URL.revokeObjectURL(this.certificateUrl);
      }
      
      this.formData = {
        name: "",
        descriptionTitle: "",
        descriptionPrefix: "在二零二四到二零二五学年表现优秀，在活跃社团群聊气氛方面发挥了先锋模范作用，被评为我社",
        descriptionSuffix: "，特发此证，以资鼓励"
      };
      this.selectedTitle = ""; // 重置下拉框选择
      this.certificateOrientation = "horizontal"; // 重置证书方向为横版
      this.certificateUrl = null;
      this.apiError = null;
    },
    
    downloadCertificate() {
      if (!this.certificateUrl) return;
      
      // 创建一个临时的a标签用于下载
      const downloadLink = document.createElement('a');
      downloadLink.href = this.certificateUrl;
      
      // 设置文件名
      const fileName = `${this.formData.name}-荣誉证书.png`;
      downloadLink.download = fileName;
      
      // 添加到文档中并触发点击
      document.body.appendChild(downloadLink);
      downloadLink.click();
      
      // 清理DOM
      document.body.removeChild(downloadLink);
    }
  },
  
  beforeUnmount() {
    this.disposed = true;
    if (this.cancelRequest) this.cancelRequest();
    // 组件销毁前清理URL对象，避免内存泄漏
    if (this.certificateUrl) {
      URL.revokeObjectURL(this.certificateUrl);
    }
  }
};
</script>

<style scoped>
.certificate-container {
  background-color: #f8f9fa;
  color: #333;
  min-height: 100vh;
  padding-bottom: 50px;
}

/* 顶部区域（使用全站统一 cic-hero 样式） */

/* 证书申请卡片 */
.certificate-card {
  background-color: white;
  border-radius: 12px;
  box-shadow: 0 5px 15px rgba(0, 0, 0, 0.05);
  overflow: hidden;
  margin-bottom: 30px;
  height: 100%;
}

.card-header {
  background-color: #f8f9fa;
  padding: 25px;
  border-bottom: 1px solid #eee;
}

.card-header h2 {
  color: #2c3e50;
  font-weight: 700;
  margin-bottom: 10px;
}

.card-body {
  padding: 25px;
}

.card-footer {
  background-color: #f8f9fa;
  padding: 25px;
  border-top: 1px solid #eee;
}

.card-footer h4 {
  color: #2c3e50;
  font-weight: 600;
  margin-bottom: 15px;
}

.card-footer ul {
  padding-left: 20px;
}

.card-footer li {
  margin-bottom: 8px;
  color: #555;
}

/* 表单样式 */
.form-group {
  margin-bottom: 20px;
}

.form-group label {
  display: block;
  margin-bottom: 8px;
  font-weight: 500;
  color: #2c3e50;
}

.required {
  color: #e74c3c;
}

.form-control {
  width: 100%;
  padding: 10px 15px;
  border: 1px solid #ddd;
  border-radius: 6px;
  font-size: 1rem;
  transition: all 0.3s;
}

.form-control:focus {
  border-color: #3498db;
  box-shadow: 0 0 0 3px rgba(52, 152, 219, 0.2);
  outline: none;
}

.form-submit {
  margin-top: 30px;
  text-align: center;
}

.btn-submit {
  background: linear-gradient(135deg, var(--accent, #3498db) 0%, #21618c 100%);
  border: none;
  padding: 12px 30px;
  font-weight: 600;
  transition: all 0.3s;
  font-size: 1.1rem;
  color: white;
  border-radius: 6px;
  cursor: pointer;
}

.btn-submit:hover {
  transform: translateY(-3px);
  box-shadow: 0 5px 15px rgba(0, 0, 0, 0.2);
}

.btn-submit:disabled {
  background: #ccc;
  cursor: not-allowed;
  transform: none;
  box-shadow: none;
}

/* 证书预览区域 */
.certificate-preview-card {
  background-color: white;
  border-radius: 12px;
  box-shadow: 0 5px 15px rgba(0, 0, 0, 0.05);
  overflow: hidden;
  margin-bottom: 30px;
  height: 100%;
  text-align: center;
}

.preview-container {
  padding: 20px;
  max-width: 100%;
  overflow: hidden;
}

.certificate-image {
  width: 100%;
  max-width: 100%;
  height: auto;
  border: 1px solid #ddd;
  border-radius: 8px;
  box-shadow: 0 3px 10px rgba(0, 0, 0, 0.1);
}

.download-container {
  padding: 20px;
  margin-bottom: 20px;
}

.btn-download {
  background: linear-gradient(to right, #27ae60, #2ecc71);
  border: none;
  padding: 12px 30px;
  font-weight: 600;
  transition: all 0.3s;
  font-size: 1.1rem;
  color: white;
  border-radius: 6px;
  cursor: pointer;
  text-decoration: none;
  display: inline-block;
}

.btn-download:hover {
  transform: translateY(-3px);
  box-shadow: 0 5px 15px rgba(0, 0, 0, 0.2);
}

/* 证书占位符 */
.certificate-placeholder {
  background-color: white;
  border-radius: 12px;
  box-shadow: 0 5px 15px rgba(0, 0, 0, 0.05);
  overflow: hidden;
  margin-bottom: 30px;
  height: 100%;
  display: flex;
  align-items: center;
  justify-content: center;
}

.placeholder-content {
  text-align: center;
  padding: 30px;
  color: #95a5a6;
}

.placeholder-icon {
  font-size: 5rem;
  margin-bottom: 20px;
  opacity: 0.5;
}

.placeholder-content h3 {
  margin-bottom: 15px;
  color: #7f8c8d;
}

.placeholder-content p {
  color: #95a5a6;
}

/* 响应式调整 */
@media (max-width: 768px) {
  .card-header, .card-body, .card-footer {
    padding: 15px;
  }
  
  .row {
    flex-direction: column;
  }
  
  .certificate-placeholder, .certificate-preview-card {
    margin-top: 20px;
  }
}
</style>