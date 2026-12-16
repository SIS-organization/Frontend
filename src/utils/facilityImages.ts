import fitnessRoomImage from "../assets/facilities/fitness-room.png";
import footballFieldImage from "../assets/facilities/football-field.jpg";
import swimmingPoolImage from "../assets/facilities/swimming-pool.jpg";
import sportsHallImage from "../assets/facilities/sports-hall.jpg";
import type { Facility } from "../api/facilities";

const imageBySport: Partial<Record<Facility["sports"][number]["code"], string>> = {
  football: footballFieldImage,
  fitness: fitnessRoomImage,
  swimming: swimmingPoolImage,
  basketball: sportsHallImage,
  volleyball: sportsHallImage,
};

export function facilityImageUrl(facility: Pick<Facility, "imageUrl" | "sports">): string | null {
  if (facility.imageUrl) return facility.imageUrl;
  return facility.sports.map(({ code }) => imageBySport[code]).find(Boolean) ?? null;
}
