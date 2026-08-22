from PIL import Image
import os

def remove_background(input_path, output_path):
    if not os.path.exists(input_path):
        print(f"Error: Input file {input_path} not found.")
        return
        
    print(f"Opening {input_path}...")
    img = Image.open(input_path)
    img = img.convert("RGBA")
    
    datas = img.getdata()
    
    newData = []
    # Convert white/light background pixels to transparent
    # Threshold 235 filters out white and near-white backgrounds cleanly
    threshold = 235
    for item in datas:
        if item[0] >= threshold and item[1] >= threshold and item[2] >= threshold:
            newData.append((255, 255, 255, 0)) # Fully transparent
        else:
            newData.append(item)
            
    img.putdata(newData)
    img.save(output_path, "PNG")
    print(f"Successfully saved transparent PNG logo to {output_path}")

if __name__ == "__main__":
    input_file = "logo.jpg"
    output_file = "logo.png"
    public_output_file = os.path.join("apps", "web", "public", "logo.png")
    
    # Run background removal for root
    remove_background(input_file, output_file)
    
    # Run background removal for public assets
    os.makedirs(os.path.dirname(public_output_file), exist_ok=True)
    remove_background(input_file, public_output_file)
