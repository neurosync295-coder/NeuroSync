import os
import shutil

dist_dir = 'dist'
to_copy = ['index.html', 'html', 'css', 'js', 'assets']

if os.path.exists(dist_dir):
    print("Cleaning existing dist directory...")
    shutil.rmtree(dist_dir)

os.makedirs(dist_dir, exist_ok=True)

print("Copying files to dist...")
for item in to_copy:
    if os.path.exists(item):
        if os.path.isdir(item):
            shutil.copytree(item, os.path.join(dist_dir, item))
        else:
            shutil.copy(item, os.path.join(dist_dir, item))
        print(f"- Copied {item}")
    else:
        print(f"- Warning: {item} not found")

print("Build complete!")
