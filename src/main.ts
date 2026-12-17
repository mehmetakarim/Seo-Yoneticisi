import { createApp } from "vue";
import { createPinia } from "pinia";
import { isTauri } from "@tauri-apps/api/core";
import { getCurrentWindow } from "@tauri-apps/api/window";
import "./baklava";
import "./styles.css";

if (isTauri() && getCurrentWindow().label === "team-chat-player") {
  void import("./components/TeamChatPlayerWindow.vue").then(({ default: TeamChatPlayerWindow }) => {
    createApp(TeamChatPlayerWindow).mount("#app");
  });
} else {
  void import("./App.vue").then(({ default: App }) => {
    createApp(App).use(createPinia()).mount("#app");
  });
}
