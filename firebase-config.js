// ============================================================================
// CẤU HÌNH FIREBASE REALTIME DATABASE CHO VOCABHUB
// ============================================================================
// Hướng dẫn:
// 1. Vào https://console.firebase.google.com/ -> Tạo Project mới (gói Spark miễn phí).
// 2. Vào mục Build -> Realtime Database -> Create Database -> Chọn chế độ "Start in test mode".
// 3. Vào Project Settings (biểu tượng bánh răng ⚙️) -> Mục "Your apps" -> Chọn Web (</>) -> Đăng ký app.
// 4. Copy các thông số trong `firebaseConfig` và dán đè vào object bên dưới.
//
// Lưu ý: Giữ nguyên từ khóa `export const firebaseConfig = { ... };`

export const firebaseConfig = {
  apiKey: "YOUR_API_KEY",
  authDomain: "YOUR_PROJECT_ID.firebaseapp.com",
  databaseURL: "https://YOUR_PROJECT_ID-default-rtdb.asia-southeast1.firebasedatabase.app",
  projectId: "YOUR_PROJECT_ID",
  storageBucket: "YOUR_PROJECT_ID.firebasestorage.app",
  messagingSenderId: "YOUR_SENDER_ID",
  appId: "YOUR_APP_ID",
};
