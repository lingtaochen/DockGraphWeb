import importlib.metadata
import sys

def check_versions():
    try:
        with open("requirements.txt", "r") as f:
            packages = [line.strip() for line in f if line.strip() and not line.startswith("#")]
    except FileNotFoundError:
        print("Error: requirements.txt not found in the current directory.")
        sys.exit(1)
        
    print(f"{'Package':<20} | {'Installed Version'}")
    print("-" * 40)
    
    for package in packages:
        # Some packages might have complex version strings (e.g., package>=1.0), so we extract just the name
        pkg_name = package.split(">")[0].split("<")[0].split("=")[0].strip()
        
        try:
            version = importlib.metadata.version(pkg_name)
            print(f"{pkg_name:<20} | {version}")
        except importlib.metadata.PackageNotFoundError:
            print(f"{pkg_name:<20} | NOT INSTALLED")

if __name__ == "__main__":
    check_versions()
