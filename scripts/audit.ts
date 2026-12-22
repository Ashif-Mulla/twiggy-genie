import { load } from "./catalogue";
const { restaurants, dishes } = load();
console.log({
  restaurants: restaurants.length,
  dishes: dishes.length,
  closed: restaurants.filter((x) => !x.is_open).length,
});
