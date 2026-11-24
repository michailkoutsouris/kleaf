import { User } from "@/components/ui/phosphor-icons";
import { Avatar, AvatarFallback } from "@/components/ui/avatar";
import { LocalAvatarImage } from "@/components/profile-avatar/LocalAvatarImage";
import { useAuth } from "@/context/AuthContext";
import { cn } from "@/lib/utils";

/**
 * Generate a stable HSL color from a string (email or user ID).
 * The hue is deterministic for a given input; saturation and lightness
 * are fixed to produce pleasant, accessible mid-range colours that
 * work in both light and dark mode.
 */
function stringToColor(str: string): string {
  let hash = 0;
  for (let i = 0; i < str.length; i++) {
    hash = str.charCodeAt(i) + ((hash << 5) - hash);
  }
  const hue = Math.abs(hash) % 360;
  return `hsl(${hue}, 55%, 45%)`;
}

function getInitials(firstName: string, lastName: string): string {
  const f = (firstName || "")[0] || "";
  const l = (lastName || "")[0] || "";
  return (f + l).toUpperCase() || "";
}

export function UserAvatar({ className }: { className?: string }) {
  const { user } = useAuth();
  if (!user) return null;

  const initials = getInitials(user.firstName, user.lastName);
  const bgColor = stringToColor(user.email || user.baUserId);

  return (
    <Avatar className={cn("h-9 w-9", className)}>
      <LocalAvatarImage
        kind="profile"
        id={user.baUserId}
        src={user.avatarUrl}
        alt={`${user.firstName} ${user.lastName}`.trim()}
      />
      <AvatarFallback
        style={{ backgroundColor: bgColor, color: "white" }}
        className="text-xs font-medium"
      >
        {initials || <User className="h-4 w-4" />}
      </AvatarFallback>
    </Avatar>
  );
}

