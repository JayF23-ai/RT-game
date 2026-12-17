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
  apiKey: "AIzaSyBIRlFkl_rcj9IReW_MmIWv7KZ3gEeI8co",
  authDomain: "rt-game-1be0a.firebaseapp.com",
  databaseURL: "https://rt-game-1be0a-default-rtdb.asia-southeast1.firebasedatabase.app",
  projectId: "rt-game-1be0a",
  storageBucket: "rt-game-1be0a.firebasestorage.app",
  messagingSenderId: "866412036698",
  appId: "1:866412036698:web:6be9ff83099161ceebce63",
};
