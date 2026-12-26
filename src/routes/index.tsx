import { createFileRoute } from "@tanstack/react-router";
import { GameApp } from "@/components/worldloom/game-app";

export const Route = createFileRoute("/")({
  component: Home,
  head: () => ({
    meta: [
      { title: "Worldloom" },
      {
        name: "description",
        content: "Shepherd a young planet across deep time. Shape land, climate, life, and a people.",
      },
      { name: "theme-color", content: "#07090c" },
    ],
  }),
});

function Home() {
  return <GameApp />;
}
