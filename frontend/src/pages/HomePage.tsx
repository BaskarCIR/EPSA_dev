import { useEffect } from "react";

const HomePage = () => {
  useEffect(() => {
    window.location.href = "/home";
  }, []);

  return null;
};

export default HomePage;
