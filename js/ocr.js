let workerPromise = null;
let progressHandler = null;
let scriptPromise = null;

function assetUrl(relativePath) {
  return new URL(relativePath, import.meta.url).href;
}

function loadTesseract() {
  if (window.Tesseract) return Promise.resolve(window.Tesseract);
  if (scriptPromise) return scriptPromise;
  scriptPromise = new Promise((resolve, reject) => {
    const script = document.createElement('script');
    script.src = assetUrl('../vendor/tesseract/tesseract.min.js');
    script.async = true;
    script.onload = () => {
      if (window.Tesseract) resolve(window.Tesseract);
      else {
        scriptPromise = null;
        reject(new Error('OCR 引擎加载失败'));
      }
    };
    script.onerror = () => {
      scriptPromise = null;
      reject(new Error('OCR 引擎加载失败，请检查网络后重试'));
    };
    document.head.appendChild(script);
  });
  return scriptPromise;
}

function progressLabel(status) {
  const map = {
    'loading tesseract core': '准备识别引擎',
    'initializing tesseract': '初始化识别引擎',
    'loading language traineddata': '加载中文识别模型',
    'initializing api': '准备识别文字',
    'recognizing text': '正在识别截图文字',
    'done': '识别完成',
  };
  return map[status] || '准备中';
}

function getWorker() {
  if (workerPromise) return workerPromise;
  workerPromise = (async () => {
    const Tesseract = await loadTesseract();
    const worker = await Tesseract.createWorker(['chi_sim', 'eng'], 1, {
      workerPath: assetUrl('../vendor/tesseract/worker.min.js'),
      corePath: assetUrl('../vendor/tesseract/'),
      langPath: assetUrl('../vendor/tessdata/').replace(/\/$/, ''),
      gzip: true,
      logger: (message) => {
        if (!progressHandler) return;
        progressHandler({
          status: message.status,
          progress: Number(message.progress) || 0,
          label: progressLabel(message.status),
        });
      },
      errorHandler: (error) => console.warn('OCR worker error', error),
    });
    await worker.setParameters({
      tessedit_pageseg_mode: '3',
      preserve_interword_spaces: '1',
    });
    return worker;
  })().catch((error) => {
    workerPromise = null;
    throw error;
  });
  return workerPromise;
}

function imageToCanvas(file) {
  return new Promise((resolve, reject) => {
    const image = new Image();
    const url = URL.createObjectURL(file);
    image.onload = () => {
      const maxWidth = 1200;
      const cropTop = Math.round(image.naturalHeight * 0.045);
      const sourceWidth = image.naturalWidth;
      const sourceHeight = Math.max(1, image.naturalHeight - cropTop);
      const scale = Math.min(1, maxWidth / sourceWidth);
      const canvas = document.createElement('canvas');
      canvas.width = Math.max(1, Math.round(sourceWidth * scale));
      canvas.height = Math.max(1, Math.round(sourceHeight * scale));
      const context = canvas.getContext('2d', { willReadFrequently: true });
      if (!context) {
        URL.revokeObjectURL(url);
        reject(new Error('无法处理图片'));
        return;
      }
      context.drawImage(image, 0, cropTop, sourceWidth, sourceHeight, 0, 0, canvas.width, canvas.height);
      URL.revokeObjectURL(url);

      try {
        const pixels = context.getImageData(0, 0, canvas.width, canvas.height);
        const data = pixels.data;
        for (let index = 0; index < data.length; index += 4) {
          const gray = data[index] * 0.299 + data[index + 1] * 0.587 + data[index + 2] * 0.114;
          const enhanced = Math.max(0, Math.min(255, (gray - 128) * 1.35 + 148));
          data[index] = enhanced;
          data[index + 1] = enhanced;
          data[index + 2] = enhanced;
        }
        context.putImageData(pixels, 0, 0);
      } catch {
        // A canvas may be tainted or memory constrained; the original image is still usable.
      }
      resolve(canvas);
    };
    image.onerror = () => {
      URL.revokeObjectURL(url);
      reject(new Error('图片无法读取'));
    };
    image.src = url;
  });
}

export function isOCRReady() {
  return Boolean(window.Tesseract);
}

export async function recognizeScreenshot(file, onProgress) {
  if (!(file instanceof Blob)) throw new Error('请选择一张支付截图');
  if (file.size > 20 * 1024 * 1024) throw new Error('图片太大了，请换一张小于 20MB 的截图');
  progressHandler = onProgress || null;
  try {
    onProgress?.({ status: 'preparing', progress: 0, label: '优化截图' });
    let image = file;
    try {
      image = await imageToCanvas(file);
    } catch (error) {
      console.warn('截图预处理失败，直接使用原图', error);
    }
    const worker = await getWorker();
    onProgress?.({ status: 'recognizing text', progress: 0, label: '正在识别截图文字' });
    const result = await worker.recognize(image);
    onProgress?.({ status: 'done', progress: 1, label: '识别完成' });
    return result.data.text || '';
  } finally {
    progressHandler = null;
  }
}

export function resetOCRProgress() {
  progressHandler = null;
}
