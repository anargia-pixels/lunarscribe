import { Button } from "@lunarscribe/components/ui/button";
import { Link } from "@tanstack/react-router";

/** The page for an address that matches no route, with the ways back. */
export function NotFound() {
  return (
    <main className="bg-background text-foreground flex min-h-svh flex-col items-center justify-center gap-4 px-6 text-center">
      <h1 className="text-2xl font-semibold tracking-tight">
        This page does not exist
      </h1>
      <div className="flex flex-wrap justify-center gap-3">
        <Button nativeButton={false} render={<Link to="/app" />}>
          Open web app
        </Button>
        <Button variant="outline" nativeButton={false} render={<Link to="/" />}>
          Go to home page
        </Button>
      </div>
    </main>
  );
}
